//! 起動した1本のエンジンへ手順を通す。何を書いてよいか、読んだ行をどこへ流すかは状態機械（`oxshogi_usi::UsiMachine`）が
//! 決める。ここは、それを持つタスク1本（アクター。`run_actor`）と、アクターへ頼むハンドルを持つ。アクターは入力（リクエスト、読んだ行、
//! 出力の終わり、書き込みの詰まり）を着いた順に状態機械へ渡し、出たこと（書き込みの列へ入れる、チケットの答えを渡す、
//! 探索へ行を流す、落とす）を出た順に行う。待つ上限は手順が持つ。
//!
//! ハンドルは2つの型に分ける。`UsiProtocol` は手順を持ち、呼び出し側（検討、対局、申告の取得）が持つ。
//! `EngineShutdown` は `quit` と kill を持ち、レジストリ（`registry`）だけが持つ。

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use oxshogi_usi::{
    Asked, Effect, EngineCommand, GameResult, GoParams, GuiCommand, InvalidUsiMessageError,
    SearchId, SearchLine, SetOption, StopReply, Ticket, UsiMachine, UsiPosition,
};
use tokio::sync::mpsc::{self, WeakUnboundedSender};
use tokio::sync::{oneshot, watch};

use crate::engine::child::{
    ChildDiagnostics, ChildWriter, EngineChild, KillOutcome, ReadEvent, Source, Waited,
    KILL_TIMEOUT,
};
use crate::engine::logging::{shown, LogThrottle, MAX_SUMMARY_LEN};
use crate::engine::{logging::cmd_summary, logging::with_cause, types::*};
use machine::{closed_error, engine_error, set_option, set_options, GONE, STALLED};
use search::Search;

const LOGT: &str = "obs_shogi::engine::protocol";

pub mod machine;
pub mod search;

/// USI の行を壊す文字を含むか。
///
/// **判断はここ1本。** USI は行指向なので、改行を混ぜられると別のコマンドを
/// 注入できる。禁止集合を各層に写すと、片方を厚くしたときにもう片方が薄いまま
/// 残る（`\u{85}` や `\u{2028}` を足す動機が出たとき、直すのは踏んだ側だけになる）。
pub fn contains_usi_breaking_char(s: &str) -> bool {
    s.chars().any(|c| c == '\n' || c == '\r' || c == '\0')
}

/// 線に出したときに USI の行を壊さないか。
///
/// **組み立てた1行を見る。** 書き込みの列が線に出すのは `Display` の結果そのもの
/// （`command.to_string()` に改行を足したもの。`run_writer`）なので、バリアントやフィールドが増えても
/// この検査は追随する。フィールドを数え上げる書き方だと増えない。
fn check_writable(command: &GuiCommand) -> Result<(), EngineError> {
    if contains_usi_breaking_char(&command.to_string()) {
        return Err(EngineError::InvalidState(format!(
            "refusing to write a command that breaks the USI line format: {}",
            cmd_summary(command)
        )));
    }
    Ok(())
}

/// 線に出る1行の欄が、行を壊す文字を含めば断る。手順がアクターへ頼む前に呼ぶ。
///
/// 頼んだ後に書き込みの列（`check_writable`）で断ると、同じリクエストの後ろの書き込み
/// （`position` の後の `go`、`setoption` の後の `isready`）は列へ入り、状態機械も書いたつもりで進む
fn refuse_breaking_field(what: &str, text: &str) -> Result<(), EngineError> {
    if contains_usi_breaking_char(text) {
        return Err(EngineError::InvalidState(format!(
            "refusing {what} that breaks the USI line format"
        )));
    }
    Ok(())
}

/// 出力が終わった、または起動に失敗したエンジンの stderr を読み切るのを待つ上限。
/// stdout と stderr の EOF は別々に着く（`ChildDiagnostics::settle_output`）。失敗の理由に
/// stderr の最後の行を載せるための待ちで、人が待たされていると感じない長さに留める。
/// 出力が終わった後のログでは、終わりを見届けるのもこの上限で並べて待つ（`listen_ended_line`）
const SETTLE_OUTPUT: Duration = Duration::from_millis(200);

/// 読めなかった行を記録する間隔。**1行ずつ書かない。** 毎秒何行も出る `info` が読めない形で来るエンジンでは、
/// 1行ずつ書くとログの予算（`LOG_FILE_BUDGET`）を数分で一周させる
const SKIPPED_LINE_LOG_INTERVAL: Duration = Duration::from_secs(10);

/// 書き込み1回に置く上限。
///
/// **1件の書き込みに掛かる。** 手順が返るまでの実時間ではない
/// （列に先客が居ればその処理時間が足される）。呼び出し側に上限を書かせると
/// 包み忘れた呼び出しが上限なしで残るので、置き場はここ1つ。
///
/// 待っている側ではなく `run_writer` の中で包むのは、待つ側だと
/// 前のジョブの処理時間が入るため。1回に書くのは
/// `position sfen ... moves ...` でも数百バイトなので、そちらだと
/// 「自分の書き込みが1バイトも始まっていないのに切れる」が起きる。
///
/// **超えても「書けなかった」とは言えない。** `run_writer` は書き込みのタスクを
/// 取り消さないので、詰まっていた書き込みはエンジンが stdin を吸った瞬間に
/// 完走してコマンドをワイヤへ出す。分かるのは「上限内に書き終わらなかった」だけ。
/// 後続を全部断る（`fail_writes`）のはそのため——**後から1件だけ届く**ことは
/// 避けられないが、その後ろに何も並ばないようにはできる。
pub const WRITE_TIMEOUT: Duration = Duration::from_secs(2);

/// 閉じたと分かる答えを受けてから、アクターが閉じたのを写しで見るまでの上限（`Handle::wait_closed`）。
/// アクターは答えの直後に写しを書くので、普通はすぐ揃う。**上限はハングの止め** —— アクターが閉じないまま答える退行があっても、
/// 手順が返らなくなる代わりに記録を1行残して進む
const CLOSED_SEEN_LIMIT: Duration = Duration::from_secs(1);

/// `usi` を送ってから `usiok` を待つ上限。
///
/// ここに掛かるのは実行ファイルの起動直後だけで、評価関数の読み込みは
/// `isready` の側に来る。長く取る理由が無い。
pub const USI_OK_TIMEOUT: Duration = Duration::from_secs(30);

/// `isready` を送ってから `readyok` を待つ上限。
///
/// `usiok` より桁で長いのは、評価関数やハッシュの確保がここで走るため。
/// 短く切ると、重い設定のエンジンが起動できないという形で出る。
pub const READY_TIMEOUT: Duration = Duration::from_secs(120);

/// 起こしたプロセスにアクターを付け、2つのハンドル（`UsiProtocol` と `EngineShutdown`）を返す（状態機械は Q0）。
///
/// **子プロセスの持ち主はアクター1つ。** ハンドルはどちらもアクターへの送り手を包むだけで、子プロセスを持たない。
/// ハンドル（`Search` が持つ `UsiProtocol` を含む）が全部落ちるとアクターが終わり、そのとき子プロセスも落ちる
/// （`run_actor`）。読み取りと書き込みの列はアクターへの送り手を weak で持つので、アクターの寿命を延ばさない
pub fn attach(child: EngineChild) -> (UsiProtocol, EngineShutdown) {
    let (inputs, received) = mpsc::unbounded_channel();
    let (writer, jobs) = mpsc::unbounded_channel();
    tokio::spawn(run_writer(child.take_writer(), jobs, inputs.downgrade()));

    let status = watch::channel(Status {
        end: None,
        searching: false,
        unreachable: EngineEnd::Exited,
    })
    .0;
    let handle = Handle {
        inputs: inputs.clone(),
        status: status.subscribe(),
        diagnostics: child.diagnostics(),
    };
    let reading = start_reading(&child, inputs.downgrade());
    let actor = UsiActor {
        child,
        machine: UsiMachine::new(),
        waiters: HashMap::new(),
        search: None,
        writer,
        status,
        inputs: inputs.downgrade(),
    };
    tokio::spawn(run_actor(actor, received));
    if !reading {
        // 読み取りを始めるのはここだけなので起きない。起きたら、待つ者が上限まで待たないように閉じる
        // （`start_reading` が渡した出力の終わりで閉じる）
        log::error!(target: LOGT, "listen: the engine output was already being read");
    }
    drop(inputs);

    (
        UsiProtocol {
            handle: handle.clone(),
        },
        EngineShutdown { handle },
    )
}

/// 手順を送るハンドル。手順（`identify`、`prepare`、`check_value`、`new_game`、`search`、`game_over`）と、
/// 終わりの見張り、直近の出力を持つ。**落とす関数を持たない**（落とすのはレジストリの `EngineShutdown`）。
///
/// アクターへの送り手を包むだけなので、`Clone` で配ってよい。持っている間はアクターと子プロセスが生きる
#[derive(Debug, Clone)]
pub struct UsiProtocol {
    handle: Handle,
}

/// 落とすハンドル。`quit` と kill を持つ。**持つのはレジストリ（`registry`）だけ**。
///
/// 手順を持たないので、レジストリは行を送れない。アクターへの送り手を包むだけなので `Clone` で持ってよい
#[derive(Debug, Clone)]
pub struct EngineShutdown {
    handle: Handle,
}

/// 2つのハンドル（`UsiProtocol` と `EngineShutdown`）の中身。アクターへの送り手と、状態の写しと、子プロセスの様子を見る `ChildDiagnostics`（落とす関数を持たない）
#[derive(Debug, Clone)]
struct Handle {
    inputs: mpsc::UnboundedSender<Input>,
    status: watch::Receiver<Status>,
    diagnostics: ChildDiagnostics,
}

/// アクターへの入力。**着いた順に1つずつ状態機械へ渡す**
enum Input {
    /// ハンドルからのリクエスト
    Ask(Request),
    /// 読んだ1行（L1〜L7、L9）。読むのは状態機械
    Line { raw: String },
    /// 出力の終わり（L8）
    OutputEnded,
    /// 書き込みが上限まで終わらなかった（W1）。書き込みの列が、詰まった書き込みの答えを返す前に送る
    WriteStalled,
}

/// リクエスト。答えの型ごとに送り先を持つ。
///
/// `answer` はチケットで待つ答え（`readyok` など）の送り先で、`reply` はリクエストを受け付けたかと、書き込みの列へ入れたもの。
/// 手順は `reply` で受け付けを知ってから書けたかを待ち（`Handle::finish`）、それから `answer` を待つ
enum Request {
    Identify {
        answer: oneshot::Sender<Result<EngineInfo, EngineError>>,
        reply: Reply<Asked<EngineInfo, ()>>,
    },
    Prepare {
        options: Vec<SetOption>,
        answer: oneshot::Sender<Result<Vec<String>, EngineError>>,
        reply: Reply<()>,
    },
    CheckValue {
        option: SetOption,
        answer: oneshot::Sender<Result<Vec<String>, EngineError>>,
        reply: Reply<()>,
    },
    NewGame {
        reply: Reply<()>,
    },
    GameOver {
        result: GameResult,
        reply: Reply<()>,
    },
    /// 探索。`Search` はアクターが作って返す（`UsiActor::start_search`）
    Search {
        position: UsiPosition,
        params: GoParams,
        reply: Reply<Search>,
    },
    Ponderhit {
        id: SearchId,
        reply: Reply<()>,
    },
    Stop {
        id: SearchId,
        answer: oneshot::Sender<Result<StopReply, EngineError>>,
        reply: Reply<Asked<(), ()>>,
    },
    /// `Search` を止めずに捨てた。誰も答えを待たない
    DropSearch {
        id: SearchId,
    },
    Quit {
        reply: Reply<()>,
    },
    /// 落とす。答えは `EngineChild::start_kill` の結果で、終わりを見届けるのは頼んだ側
    Kill {
        reply: oneshot::Sender<Result<(), KillOutcome>>,
    },
    /// 状態機械を通さずに書き込みの列へ入れる（詰まりを作るテストだけが使う）
    #[cfg(test)]
    Write {
        command: GuiCommand,
        reply: Reply<()>,
    },
}

/// リクエストを受け付けたかと、そのとき書き込みの列へ入れたもの
type Reply<T> = oneshot::Sender<(Result<T, EngineError>, Written)>;

/// チケットで待つ者。手順ごとに答えの型が違うので、送り先を型ごとに持つ
enum Waiter {
    Named(oneshot::Sender<Result<EngineInfo, EngineError>>),
    Prepared(oneshot::Sender<Result<Vec<String>, EngineError>>),
    Checked(oneshot::Sender<Result<Vec<String>, EngineError>>),
    Stopped(oneshot::Sender<Result<StopReply, EngineError>>),
}

/// 状態機械の写し（`UsiActor::status`）。ハンドルがアクターに頼まずに読む
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Status {
    end: Option<EngineEnd>,
    searching: bool,
    /// 届かない理由の元（`UsiMachine::unreachable_end`）
    unreachable: EngineEnd,
}

/// 1回の `UsiActor::step` で書き込みの列へ入れたもの。書けたかを待つのは、頼んだ手順（`Handle::finish`）
#[must_use]
#[derive(Default)]
struct Written {
    replies: Vec<Result<oneshot::Receiver<Result<(), EngineError>>, EngineError>>,
    /// 状態機械が落とす指示を出した
    kill: bool,
}

/// アクター。状態機械と、その答えを待つ者と、子プロセスを持つ。**`run_actor` のタスクだけが触る**
struct UsiActor {
    /// 子プロセス。**アクターが終わると落ちる**（`EngineChild` の Drop）
    child: EngineChild,
    machine: UsiMachine,
    /// チケットごとの答えの送り先。答えを渡したら外す。待つ者が諦めていれば、送っても黙って捨てられる
    waiters: HashMap<Ticket, Waiter>,
    /// 走っている探索へ行を流す先。状態機械が走らせる探索は高々1本（不変条件2）
    search: Option<(SearchId, mpsc::UnboundedSender<SearchLine>)>,
    /// 書き込みの列。**投入順がそのままワイヤ上の順になる**（`run_writer`）
    writer: mpsc::UnboundedSender<WriteJob>,
    /// 閉じたか・探索中かの写し。待つ者（終わりの見張り、前の探索の終わりを待つ手順「探索」）が
    /// アクターに頼まずに待てるように置く。書くのは `step` だけ
    status: watch::Sender<Status>,
    /// 自分への送り手。`Search` を作るときだけ強める。**weak であることが要る**——strong を持つと
    /// アクターが自分の入力を生かし続け、ハンドルを全部捨てても終わらない
    inputs: WeakUnboundedSender<Input>,
}

/// アクター。入力を着いた順に1つずつ処理する。**処理（`UsiActor::handle`）は同期で、await 点を持たない**——
/// 落とすのを見届ける間（`KILL_TIMEOUT`）も、待つのは頼んだ側（`EngineShutdown::kill_engine`）で、アクターは次の入力に答える。
///
/// ハンドルが全部落ちたら終わる。終わる前に kill（R11）を渡し、待っているチケットに答えて閉じた理由を `Requested` にする。
/// 子プロセスはアクターと一緒に落ちる（`EngineChild` の Drop）
async fn run_actor(mut actor: UsiActor, mut inputs: mpsc::UnboundedReceiver<Input>) {
    while let Some(input) = inputs.recv().await {
        actor.handle(input);
    }
    let ((), _dropped_with_the_child) = actor.step(|actor| actor.machine.kill());
    log::debug!(target: LOGT, "actor: every handle is gone; ending the engine");
}

/// プロセスの終わりを待つハンドル。**子プロセスもアクターへの送り手も持たない**ので、
/// 待っている間もプロセスの寿命を延ばさない
pub struct EngineEndWatch {
    diagnostics: ChildDiagnostics,
    status: watch::Receiver<Status>,
}

impl EngineEndWatch {
    /// 閉じるまで待ち、理由を返す。**既に閉じていればすぐ返る**（`watch` は今の値から見る）
    pub async fn wait(&mut self) -> EngineEnd {
        let end = match self.status.wait_for(|status| status.end.is_some()).await {
            Ok(status) => status.end,
            Err(_) => None,
        };
        // 送り手が消えた（`Err`）のは、アクターごと終わったとき。ハンドルが全部捨てられている
        end.unwrap_or(EngineEnd::Requested)
    }

    /// 閉じていれば、その理由。待たない
    pub fn ended(&self) -> Option<EngineEnd> {
        self.status.borrow().end
    }

    /// 終わったエンジンが最後に出した行。**stderr の読み切りを `SETTLE_OUTPUT` まで待つ**
    /// （待たないのは `UsiProtocol::recent_output`）
    pub async fn final_output(&self) -> Option<String> {
        self.diagnostics.settle_output(SETTLE_OUTPUT).await;
        summarize_recent(&self.diagnostics.recent_lines())
    }
}

/// 書き込みの列に流す1件。
struct WriteJob {
    command: GuiCommand,
    reply: oneshot::Sender<Result<(), EngineError>>,
}

/// 書き込みを1本の列にする理由。
///
/// **投入順＝ワイヤ上の順**であることを、この列だけで保証する。
/// 呼び出しごとにタスクを投げると、どのタスクが先に stdin のロックを取るかは
/// **投入順と無関係**になり、`stop` が `go` を追い越す。
///
/// 1件の書き込みは別のタスクに出し、その完了を上限つきで待つ。**待つのをやめても
/// 書き込みは取り消さない**——途中で取り消すと行の半分だけがワイヤに残り、
/// エンジンは次の行と繋げて読む。
///
/// 上限に当たったら、詰まった書き込みに答える**前に**アクターへ知らせる（`Input::WriteStalled`）。
/// 答えを受けた手順が次に頼むことは、アクターが詰まりを状態機械へ渡した後に着く
async fn run_writer(
    writer: Option<ChildWriter>,
    mut jobs: mpsc::UnboundedReceiver<WriteJob>,
    actor: WeakUnboundedSender<Input>,
) {
    let writer = writer.map(Arc::new);
    // 1件でも上限に達したら、**それ以降は書かずに断る。**
    //
    // 詰まっているジョブは取り消さない（取り消すと行の半分がワイヤに残る）。後ろを
    // 通すと、「送れなかった」と判断した側が出した `gameover` が、その `go` の
    // 後ろに並ぶ（探索中のエンジンへ `gameover`＝不変条件3 の違反）。
    // 状態機械を閉じるだけでは、**既に列にあるジョブ**は止まらない。
    let mut stalled = false;

    while let Some(WriteJob { command, reply }) = jobs.recv().await {
        let summary = cmd_summary(&command);

        if stalled {
            let _ = reply.send(Err(EngineError::CommunicationFailed(
                STALLED.to_string().into(),
            )));
            log::warn!(target: LOGT, "write: refused after a stall cmd={summary}");
            continue;
        }

        let Some(writer) = writer.as_ref().map(Arc::clone) else {
            let _ = reply.send(Err(EngineError::NotInitialized(GONE.to_string())));
            continue;
        };
        let line = command.to_string();
        let write = tokio::spawn(async move {
            match writer.write_line(&line).await {
                Ok(()) => Ok(()),
                // 閉じてあるのは落とした後だけ（`EngineChild::start_kill`）
                Err(e) if e.kind() == std::io::ErrorKind::NotConnected => {
                    Err(EngineError::NotInitialized(GONE.to_string()))
                }
                Err(e) => Err(EngineError::CommunicationFailed(with_cause(&e).into())),
            }
        });

        // **上限はここ。** 待っている側で包むと、前のジョブの処理時間が入る
        let written = match tokio::time::timeout(WRITE_TIMEOUT, write).await {
            Ok(Ok(result)) => result,
            Ok(Err(e)) => Err(EngineError::CommunicationFailed(
                format!("write task failed: {e}").into(),
            )),
            Err(_) => {
                stalled = true;
                // アクターが終わっていれば知らせる先は無い（ハンドルが全部捨てられ、子プロセスも落ちている）
                if let Some(actor) = actor.upgrade() {
                    let _ = actor.send(Input::WriteStalled);
                }
                Err(EngineError::Timeout(format!(
                    "{TIMED_OUT} accepting the write; it may still arrive"
                )))
            }
        };

        if let Err(e) = &written {
            log::warn!(target: LOGT, "write: failed cmd={summary} err={e}");
        }
        let _ = reply.send(written);
    }
}

impl UsiActor {
    /// 入力を1つ処理する。**同期。await 点を持たない**（`run_actor`）
    fn handle(&mut self, input: Input) {
        match input {
            Input::Ask(request) => self.answer(request),
            Input::Line { raw } => {
                // 行から書き込みは出ない（状態機械が行に答えて書くことは無い）。出ても列へは入っている
                let ((), _nobody_waits) = self.step(|actor| actor.machine.on_line(&raw));
            }
            Input::OutputEnded => self.on_output_end(),
            Input::WriteStalled => self.fail_writes(),
        }
    }

    /// リクエストを状態機械へ渡し、受け付けたかを返す。チケットで待つリクエストは、送り先をチケットを受け取ったのと同じ
    /// `step` の入力の中で `waiters` に置く——`step` は入力の後で出たことを行うので、`step` を出てから置くと、
    /// その `step` が同じチケットに出した答えの送り先が無く、答えが黙って消える
    fn answer(&mut self, request: Request) {
        match request {
            Request::Identify { answer, reply } => {
                let (asked, written) = self.step(|actor| {
                    Ok(match actor.machine.identify().map_err(engine_error)? {
                        Asked::Done(info) => Asked::Done(EngineInfo::from(info)),
                        Asked::Waiting(ticket) => {
                            actor.waiters.insert(ticket, Waiter::Named(answer));
                            Asked::Waiting(())
                        }
                    })
                });
                let _ = reply.send((asked, written));
            }
            Request::Prepare {
                options,
                answer,
                reply,
            } => {
                let (asked, written) = self.step(|actor| {
                    let ticket = actor.machine.prepare(&options).map_err(engine_error)?;
                    actor.waiters.insert(ticket, Waiter::Prepared(answer));
                    Ok(())
                });
                let _ = reply.send((asked, written));
            }
            Request::CheckValue {
                option,
                answer,
                reply,
            } => {
                let (asked, written) = self.step(|actor| {
                    let ticket = actor.machine.check_value(option).map_err(engine_error)?;
                    actor.waiters.insert(ticket, Waiter::Checked(answer));
                    Ok(())
                });
                let _ = reply.send((asked, written));
            }
            Request::NewGame { reply } => {
                let (asked, written) =
                    self.step(|actor| actor.machine.new_game().map_err(engine_error));
                let _ = reply.send((asked, written));
            }
            Request::GameOver { result, reply } => {
                let (asked, written) =
                    self.step(|actor| actor.machine.game_over(result).map_err(engine_error));
                let _ = reply.send((asked, written));
            }
            Request::Search {
                position,
                params,
                reply,
            } => {
                let (asked, written) = self.step(|actor| actor.start_search(position, params));
                // 頼んだ手順が既に捨てられていたら、`Search` はここで落ち、その `Drop` が `stop` を頼む
                let _ = reply.send((asked, written));
            }
            Request::Ponderhit { id, reply } => {
                let (asked, written) =
                    self.step(|actor| actor.machine.ponderhit(id).map_err(engine_error));
                let _ = reply.send((asked, written));
            }
            Request::Stop { id, answer, reply } => {
                let (asked, written) = self.step(|actor| {
                    Ok(match actor.machine.stop(id).map_err(engine_error)? {
                        Asked::Done(()) => Asked::Done(()),
                        Asked::Waiting(ticket) => {
                            actor.waiters.insert(ticket, Waiter::Stopped(answer));
                            Asked::Waiting(())
                        }
                    })
                });
                let _ = reply.send((asked, written));
            }
            Request::DropSearch { id } => {
                // 書けたかを待つ者は居ない。書けなければ書き込みの列が記録する
                let ((), _nobody_waits) = self.step(|actor| actor.machine.drop_search(id));
            }
            Request::Quit { reply } => {
                let ((), written) = self.step(|actor| actor.machine.quit());
                let _ = reply.send((Ok(()), written));
            }
            Request::Kill { reply } => {
                let ((), written) = self.step(|actor| actor.machine.kill());
                // 状態機械は kill に必ず落とす指示で答える（閉じた後も。2回目は空振りする）
                let started = if written.kill {
                    self.child.start_kill()
                } else {
                    Err(KillOutcome::AlreadyRequested)
                };
                let _ = reply.send(started);
            }
            #[cfg(test)]
            Request::Write { command, reply } => {
                let written = Written {
                    replies: vec![self.enqueue_write(command)],
                    kill: false,
                };
                let _ = reply.send((Ok(()), written));
            }
        }
    }

    /// 手順「探索」のリクエストを状態機械へ渡し、**渡した直後に `Search` を作る**。ここで作るので、頼んだ手順が
    /// 答えを受け取る前に捨てられても、`Search` は落ちるときに `stop` を頼む（`Search` の Drop）。
    /// 走り始めた探索が誰にも持たれずに残らない
    fn start_search(
        &mut self,
        position: UsiPosition,
        params: GoParams,
    ) -> Result<Search, EngineError> {
        let mate = params.mate.is_some();
        let id = self
            .machine
            .search(position, params)
            .map_err(engine_error)?;
        let (tx, lines) = mpsc::unbounded_channel();
        self.search = Some((id, tx));
        // 弱めた送り手が強められないのは、ハンドルが全部落ちた後だけ。アクターはこの後で終わって落とす
        let inputs = self
            .inputs
            .upgrade()
            .ok_or_else(|| engine_error(self.machine.cannot_reach()))?;
        let handle = Handle {
            inputs,
            status: self.status.subscribe(),
            diagnostics: self.child.diagnostics(),
        };
        Ok(Search::new(UsiProtocol { handle }, id, lines, mate))
    }

    /// 状態機械を1回動かし、出たことを出た順に行う。**同期。await 点を持たない。**
    ///
    /// 状態機械が出した書き込みも、出た順にここで列へ入れる。出た順がそのまま線の順になる
    /// （`docs/state-transitions/engine.md` の不変条件1）
    fn step<R>(&mut self, input: impl FnOnce(&mut Self) -> R) -> (R, Written) {
        let result = input(self);
        let mut written = Written::default();
        let mut ended = None;
        for effect in self.machine.take_effects() {
            match effect {
                Effect::Write(command) => written.replies.push(self.enqueue_write(command)),
                Effect::Named(ticket, answer) => {
                    if let Some(Waiter::Named(tx)) = self.waiters.remove(&ticket) {
                        let _ = tx.send(answer.map(EngineInfo::from).map_err(engine_error));
                    }
                }
                Effect::Prepared(ticket, answer) => {
                    if let Some(Waiter::Prepared(tx)) = self.waiters.remove(&ticket) {
                        let _ = tx.send(answer.map_err(engine_error));
                    }
                }
                Effect::Checked(ticket, answer) => {
                    if let Some(Waiter::Checked(tx)) = self.waiters.remove(&ticket) {
                        let _ = tx.send(answer.map_err(engine_error));
                    }
                }
                Effect::Stopped(ticket, answer) => {
                    if let Some(Waiter::Stopped(tx)) = self.waiters.remove(&ticket) {
                        let _ = tx.send(answer.map_err(engine_error));
                    }
                }
                Effect::ToSearch(id, line) => {
                    if let Some((current, tx)) = &self.search {
                        if *current == id {
                            let _ = tx.send(line);
                        }
                    }
                }
                Effect::SearchEnded(id) => ended = Some(id),
                Effect::Kill => written.kill = true,
                Effect::Note(text) => log::warn!(target: LOGT, "{text}"),
            }
        }
        let status = Status {
            end: self.machine.end(),
            searching: self.machine.is_searching(),
            unreachable: self.machine.unreachable_end(),
        };
        self.status.send_if_modified(|current| {
            let changed = *current != status;
            *current = status;
            changed
        });
        // 探索への送り手は、写しを書いてから落とす。行が途切れたのを見た `Search` が届かない理由を
        // 写しから組むとき（`Search::next_line`）、閉じた後の写しが既にあるように
        if ended.is_some() && self.search.as_ref().map(|(current, _)| *current) == ended {
            self.search = None;
        }
        (result, written)
    }

    /// 書き込みの列へ入れる。**同期。await 点を持たない**（`step` の中で呼ぶ）
    fn enqueue_write(
        &self,
        command: GuiCommand,
    ) -> Result<oneshot::Receiver<Result<(), EngineError>>, EngineError> {
        // **最後の砦。** 手順もアクターへ頼む前に弾いている（ここで断ると、同じ `step` の後ろの
        // 書き込みは列へ入る）が、そちらは入口ごとに書く検証なので、入口を足した人が素通りするのを
        // 止めるものが無い。ここは書き込みの列へ入る唯一の経路
        check_writable(&command)?;

        let (reply, rx) = oneshot::channel();
        if self.writer.send(WriteJob { command, reply }).is_err() {
            return Err(EngineError::NotInitialized(GONE.to_string()));
        }
        Ok(rx)
    }

    /// 書き込みが詰まった後の後始末（表の W1）。
    ///
    /// 断る箇所は2つに分かれる。**既に列にあるジョブ**は `run_writer` の `stalled` が、
    /// **これから手順に入る呼び出し**はここで閉じた状態機械が断る。
    ///
    /// **このプロセスには二度と書けない。** 詰まった書き込みのタスクが stdin の
    /// ロックを握ったままになる。落とすことはできる（`kill_engine` は stdin の
    /// ロックを待たない）ので、復帰は落として新しいプロセスを起動し直すこと。
    fn fail_writes(&mut self) {
        let ((), _nothing_written) = self.step(|actor| actor.machine.on_write_stalled());
        log::error!(
            target: LOGT,
            "write: stalled; refusing every later write on this process (→ F-26)"
        );
    }

    /// 出力の終わり（L8）。**溜まっていた行を渡し切った後に着く**（読み取りは1本で、行と同じ列へ送る）
    fn on_output_end(&mut self) {
        let ((), _nothing_written) = self.step(|actor| actor.machine.on_output_end());
        if self.machine.end() == Some(EngineEnd::Requested) {
            log::debug!(target: LOGT, "listen: engine output ended after the kill");
            return;
        }
        // **原因を残す。** 検討や対局の途中で落ちたエンジンの手掛かりは、
        // 直近の出力（assert の文言は stderr に出る）と終わり方しか無い。
        // 見届けるのを待つので、アクターの外で書く（アクターは待たない）
        let diagnostics = self.child.diagnostics();
        tokio::spawn(async move {
            log::warn!(
                target: LOGT,
                "{}",
                listen_ended_line(&diagnostics, SETTLE_OUTPUT).await
            );
        });
    }
}

/// 読み取りを始め、読んだ行をアクターへ送る。始められなかったら `false`。
///
/// 読み取りのタスク（`EngineChild::read_stdout`）から、アクターの入力の列へ直に送る。**行ごとに `spawn` しない**——
/// どのタスクが先にアクターへ着くかがランタイム任せになり、`id name` と `usiok` が入れ替わると名前の無い名乗りになる。
///
/// アクターへの送り手は weak で持つ（アクターの寿命を延ばさない）。アクターが既に終わっていれば読むのをやめる
fn start_reading(child: &EngineChild, actor: WeakUnboundedSender<Input>) -> bool {
    // 読めない行も状態機械へ渡す（`option` 行と `checkmate` 行は読めなくても受ける。上限で切った行は `read_even_when_cut`）。
    // **読み取りは止めない**——止めると、エンジンが生きたまま以後の出力が全部消える。
    // 読めなかった数の記録は時計が要るので、状態機械ではなくここで間引く
    let mut skipped = 0u64;
    let mut throttle = LogThrottle::new(SKIPPED_LINE_LOG_INTERVAL);
    let reading = Reading { actor };
    child.read_stdout(move |event| match event {
        ReadEvent::Line { raw, truncated } => {
            if truncated || is_unreadable(&raw) {
                skipped += 1;
                if throttle.allow() {
                    log::debug!(
                        target: LOGT,
                        "listen: skipped {skipped} line(s) it could not parse; last: {}",
                        shown(&raw, MAX_SUMMARY_LEN)
                    );
                    skipped = 0;
                }
            }
            if truncated && !read_even_when_cut(&raw) {
                return reading.is_open();
            }
            reading.send(Input::Line { raw })
        }
        // 出力の終わりは `Reading` が落ちるときに送る
        ReadEvent::Eof => false,
    })
}

/// 読み取りがアクターへ送るための送り手。**落ちるときに出力の終わりを送る。**
///
/// 読み取りの終わり方は1つではない（stdout の EOF、読み取り自体の失敗、始められなかった）が、
/// どの終わり方でも読み取りのタスクと一緒にこれが落ちるので、ここに置けば終わり方を数え上げずに済む。
/// 行と同じ列へ、行の後に送るので、まだ渡していない行（`bestmove` を返した直後に終わるエンジンの手）を捨てない
struct Reading {
    actor: WeakUnboundedSender<Input>,
}

/// 上限で切った行のうち、状態機械へ渡すもの。`option` 行（宣言の上限で数える）と `checkmate` 行
/// （読めなければ「読めない答え」で詰み探索を終える）は、切れていても状態機械が生の行から読む。
/// 他の行は渡さない（切れた読み筋や名前を、読めた行として扱わない）
fn read_even_when_cut(raw: &str) -> bool {
    matches!(raw.split_whitespace().next(), Some("option" | "checkmate"))
}

/// 状態機械が読めない行か。**知らない語で始まる行は数えない**（`usi` を待つ前の挨拶など、読めなくて当たり前の行）。
///
/// 状態機械は読めたかを返さないので、記録のためにもう一度読む
fn is_unreadable(raw: &str) -> bool {
    matches!(
        raw.parse::<EngineCommand>(),
        Err(e) if !matches!(e, InvalidUsiMessageError::UnknownCommand(_))
    )
}

impl Reading {
    /// アクターが終わっていなければ `true`
    fn is_open(&self) -> bool {
        self.actor.upgrade().is_some()
    }

    /// アクターへ送る。アクターが既に終わっていれば `false`（読むのをやめる）
    fn send(&self, input: Input) -> bool {
        self.actor
            .upgrade()
            .is_some_and(|actor| actor.send(input).is_ok())
    }
}

impl Drop for Reading {
    fn drop(&mut self) {
        self.send(Input::OutputEnded);
    }
}

impl Handle {
    /// アクターへリクエストを送り、受け付けたかと、書き込みの列へ入れたものを受け取る
    async fn ask<T>(
        &self,
        request: impl FnOnce(Reply<T>) -> Request,
    ) -> Result<(T, Written), EngineError> {
        let (reply, replied) = oneshot::channel();
        if self.inputs.send(Input::Ask(request(reply))).is_err() {
            return Err(self.cannot_reach());
        }
        match replied.await {
            Ok((Ok(asked), written)) => Ok((asked, written)),
            Ok((Err(e), _refused_writes_nothing)) => Err(e),
            Err(_) => Err(self.cannot_reach()),
        }
    }

    /// アクターが書き込みの列へ入れたものが書けたかを、入れた順に待つ。最初の失敗を返す。
    ///
    /// 上限に当たった（`EngineError::Timeout`）なら、アクターが詰まりを状態機械へ渡して閉じるのを見てから返す。
    /// 書き込みの列は詰まりをアクターへ先に知らせている（`run_writer`）ので、待ちは短い。返った後のリクエストと
    /// 届かない理由（`cannot_reach`）が、閉じた状態を見るように
    async fn finish(&self, written: Written) -> Result<(), EngineError> {
        for reply in written.replies {
            let result = match reply?.await {
                Ok(result) => result,
                // 列のタスクが落ちた
                Err(_) => Err(EngineError::CommunicationFailed(
                    "the writer stopped".to_string().into(),
                )),
            };
            if matches!(result, Err(EngineError::Timeout(_))) {
                self.wait_closed().await;
            }
            result?;
        }
        Ok(())
    }

    /// アクターが閉じたのを写しで見るまで待つ（上限 `CLOSED_SEEN_LIMIT`）。閉じたと分かっている回
    /// （探索の行が途切れた、書き込みが詰まった）に、届かない理由を写しから組む前に呼ぶ。
    ///
    /// アクターは閉じた答え（探索の送り手を落とす、詰まった書き込みに答える）と写しを別々に渡すので、
    /// 答えを先に見た側が写しを読むと、閉じる前の写しを読みうる。順の約束に頼らず、ここで待つ
    async fn wait_closed(&self) {
        let mut status = self.status.clone();
        let closed = async { status.wait_for(|status| status.end.is_some()).await.is_ok() };
        match tokio::time::timeout(CLOSED_SEEN_LIMIT, closed).await {
            // 閉じたか（`true`）、写しの送り手が消えた（`false`。アクターごと終わった）
            Ok(_closed_or_gone) => {}
            Err(_) => log::warn!(
                target: LOGT,
                "the actor did not close within {CLOSED_SEEN_LIMIT:?} after an answer that implies it"
            ),
        }
    }

    /// 閉じたのを待ってから、届かなくなった理由を組む（`wait_closed`）
    async fn closed_reason(&self) -> EngineError {
        self.wait_closed().await;
        self.cannot_reach()
    }

    /// 届かなくなった理由。状態の写しから組む（アクターに頼まない）
    fn cannot_reach(&self) -> EngineError {
        closed_error(self.status.borrow().unreachable)
    }

    /// 起動の失敗に直近の出力を添える（`FailureDetail::last_output`）。理由の欄は変えない。
    /// 添えるのは `StartupFailed` と `CommunicationFailed` だけで、時間切れ（`TIMED_OUT` で
    /// 始まる）には添えない。**既に添えてあれば添え直さない**——先に添えたほうが失敗に近い
    async fn with_recent_output(&self, mut error: EngineError) -> EngineError {
        let slot = match &mut error {
            EngineError::StartupFailed(detail) => &mut detail.last_output,
            EngineError::CommunicationFailed(detail) => &mut detail.last_output,
            _ => return error,
        };
        if slot.is_some() {
            return error;
        }
        // stderr の読み切りを待つのは、閉じたかプロセスが終わった回だけ。
        // 生きているプロセスの stderr は待っても閉じず、待ちが起動の締切の外に出る
        let ended = self.status.borrow().end.is_some() || self.diagnostics.exit_now().is_some();
        if ended {
            self.diagnostics.settle_output(SETTLE_OUTPUT).await;
        }
        *slot = summarize_recent(&self.diagnostics.recent_lines());
        error
    }
}

impl UsiProtocol {
    /// 届かなくなった理由を文言にする。
    ///
    /// **閉じる理由は1つではない**（読み取りが終わった、書き込みが詰まった、こちらが落とした）。
    /// 利用者に見せる説明も次の手も違うので、1つの文言に潰さない（`machine` の `closed_error`）
    pub(crate) fn cannot_reach(&self) -> EngineError {
        self.handle.cannot_reach()
    }

    /// 手順「名乗り」。`usi` を送り `usiok` までを読み取る。2回目以降は覚えた答えを返す。
    ///
    /// 名前に取得の接頭辞を付けないのは、覚えた値を返すだけでなく、初回はエンジンと往復するため。
    ///
    /// `usiok` を返さないエンジンでここが返らないと、呼び出し元の起動処理ごと
    /// 止まったまま利用者に何も出ない。`timeout` はそのための打ち切り。
    ///
    /// **打ち切っても `EngineError::Timeout` を名乗らない。** 起動できて `usi` にも
    /// `usiok` を返さない実行ファイルは、待ち直しても同じ時間を使って同じ結果になる。
    /// `TIMED_OUT`（`engine/types.rs`）で始まる文言は「遅かっただけで設定は正しい」
    /// という意味に受け手が使う（F-27）ので、ここが名乗ると**パスを直す導線が出ない**。
    ///
    /// **同時に呼ぶと、後の呼び出し側は `usi` を送り直さずに同じ答えを待つ**（状態機械の (Q0, R1)）。
    /// 上限はそれぞれの呼び出し側が自分の `timeout` で持つ
    pub async fn identify(&self, timeout: Duration) -> Result<EngineInfo, EngineError> {
        let (answer, answered) = oneshot::channel();
        let asked = self
            .handle
            .ask(|reply| Request::Identify { answer, reply })
            .await;
        let written = match asked {
            Ok((Asked::Done(info), _nothing_written)) => return Ok(info),
            Ok((Asked::Waiting(()), written)) => written,
            Err(e) => return Err(self.handle.with_recent_output(e).await),
        };
        if let Err(e) = self.handle.finish(written).await {
            return Err(self.handle.with_recent_output(e).await);
        }
        let answered = match tokio::time::timeout(timeout, answered).await {
            Ok(Ok(answered)) => answered,
            Ok(Err(_)) => Err(self.cannot_reach()),
            Err(_) => Err(EngineError::StartupFailed(
                StartupReason::NoUsiOk { waited: timeout }.into(),
            )),
        };
        match answered {
            Ok(info) => Ok(info),
            Err(e) => Err(self.handle.with_recent_output(e).await),
        }
    }

    /// 手順「準備」。`setoption` を並べた順に送り、`isready` を必ず送って `readyok` を待つ。
    /// 返すのは、その間にエンジンが出した `info string` の文（定跡を読めたかを
    /// `binding::book_load_warning` が判定する）。
    ///
    /// 準備済みでも `isready` を送る。`setoption` を送った後は、評価関数や定跡を読み直させるために
    /// `isready` が要る（やねうら王はそこで読む）。準備済みを理由に飛ばすと、送った設定が効かない。
    ///
    /// - `deadline`: 全体の締切。`setoption` を送る前と `readyok` を待つ前に残りを見る。`None` なら締切なし
    /// - `ready_limit`: `readyok` を待つ上限。締切の残りと小さいほうを使う。`None` なら上限なし
    ///   （検討は、DNN 系の初回の読み込みに上限を置けないので `None` を渡す）。
    ///   **上限は書き込みを渡してから数える。** 締切から時間を借りて呼ぶ側（対局の `START_TIMEOUT`）で、
    ///   書き込みぶんが締切の外に出ないように
    ///
    /// **並べ替えない。** 値の解釈が前の `setoption` に依存するエンジンがあるので、順は呼び出し側が決める。
    /// 値の検査（件数・長さ・行を壊す文字）は呼び出し側のレイヤ（`setup::validate_options`）が先に済ませる。
    /// 送る途中や `readyok` の前にエンジンが落ちたら、直近の出力を添えて返す。
    /// 待っている最中に `kill_engine` されたら `Cancelled` で返る。
    ///
    /// 途中で future を捨てても、状態機械は `readyok` を待ったまま残る（状態機械の (Q1, L4) で待機へ移る）
    pub async fn prepare(
        &self,
        options: &[SetOptionValue],
        deadline: Option<std::time::Instant>,
        ready_limit: Option<Duration>,
    ) -> Result<Vec<String>, EngineError> {
        if let Some(deadline) = deadline {
            if !options.is_empty() {
                remaining(deadline, "the options were sent")?;
            }
        }
        let limit = match deadline {
            Some(deadline) => {
                let left = remaining(deadline, "the engine said readyok")?;
                Some(ready_limit.map_or(left, |limit| limit.min(left)))
            }
            None => ready_limit,
        };
        let ready_deadline = limit.map(|limit| tokio::time::Instant::now() + limit);
        // 線を壊す値は、アクターへ頼む前に断る。頼んでから書き込みの列で断ると、
        // 後ろの `setoption` と `isready` だけが線に出る
        for SetOptionValue { name, value } in options {
            refuse_breaking_field("an option name", name)?;
            refuse_breaking_field("an option value", value)?;
        }
        let options = set_options(options);

        let (answer, answered) = oneshot::channel();
        let asked = self
            .handle
            .ask(|reply| Request::Prepare {
                options,
                answer,
                reply,
            })
            .await;
        let written = match asked {
            Ok(((), written)) => written,
            Err(e) => return Err(self.handle.with_recent_output(e).await),
        };
        if let Err(e) = self.handle.finish(written).await {
            return Err(self.handle.with_recent_output(e).await);
        }

        let answered = match ready_deadline {
            None => answered.await,
            Some(ready_deadline) => {
                // **残りが尽きたら、待たずに締切として断る。** `timeout(ZERO, _)` は
                // 内側を1回 poll してから `Elapsed` を返すので、そのまま渡すと
                // 「エンジンが `readyok` を返さなかった」で返る——**そのエンジンには
                // 1ナノ秒も与えていない**のに、利用者は評価関数のパスを疑うことになる
                let left = ready_deadline.saturating_duration_since(tokio::time::Instant::now());
                if left.is_zero() {
                    return Err(EngineError::Timeout(format!(
                        "{TIMED_OUT} before waiting for readyok"
                    )));
                }
                match tokio::time::timeout(left, answered).await {
                    Ok(answered) => answered,
                    Err(_) => {
                        return Err(EngineError::Timeout(format!(
                            "{TIMED_OUT} waiting for readyok"
                        )))
                    }
                }
            }
        };
        let texts = match answered {
            Ok(texts) => texts,
            Err(_) => Err(self.cannot_reach()),
        };
        match texts {
            Ok(texts) => Ok(texts),
            Err(e) => Err(self.handle.with_recent_output(e).await),
        }
    }

    /// 手順「値の確認」。`setoption` を1つ送り、続けて `usi` を送って `usiok` を待つ。
    /// 返すのは、その間にエンジンが出した `info string` の文で、`limit` までに `usiok` が
    /// 来なければ `None`。
    ///
    /// **`isready` を使わない。** 評価関数の読み込みが走る。`usi` に返る行はオプションの宣言を
    /// 伴うが、宣言は作り直さない（名乗りで覚えたものを使う）。値の解釈は呼び出し側が行う
    /// （`setup::check_book_path_support`）。`readyok` の前に呼ぶ。
    ///
    /// `limit` までに `usiok` が返らなくても、状態機械は `usiok` を待ったまま残る。続けて準備（`prepare`）を
    /// 頼めば、確認を諦めて準備へ進む（状態機械の (Q2c, R2)）
    pub async fn check_value(
        &self,
        name: &str,
        value: &str,
        limit: Duration,
    ) -> Result<Option<Vec<String>>, EngineError> {
        // 線を壊す値は、アクターへ頼む前に断る（`prepare` と同じ）
        refuse_breaking_field("an option name", name)?;
        refuse_breaking_field("an option value", value)?;
        let option = set_option(&SetOptionValue {
            name: name.to_string(),
            value: value.to_string(),
        })?;
        let (answer, answered) = oneshot::channel();
        let asked = self
            .handle
            .ask(|reply| Request::CheckValue {
                option,
                answer,
                reply,
            })
            .await;
        let written = match asked {
            Ok(((), written)) => written,
            Err(e) => return Err(self.handle.with_recent_output(e).await),
        };
        if let Err(e) = self.handle.finish(written).await {
            return Err(self.handle.with_recent_output(e).await);
        }
        let answered = match tokio::time::timeout(limit, answered).await {
            Ok(Ok(answered)) => answered.map(Some),
            Ok(Err(_)) => Err(self.cannot_reach()),
            Err(_) => Ok(None),
        };
        // 落ちたら直近の出力を添える（起動の他の段階と同じ。原因は stderr にある）
        match answered {
            Ok(answer) => Ok(answer),
            Err(e) => Err(self.handle.with_recent_output(e).await),
        }
    }

    /// 手順「新しい対局」。`usinewgame` を送る。待つのは書けたことだけ（USI はこれに返す行を持たない）。
    /// 準備（`prepare`）の後に呼ぶ。`readyok` の前は積まずに断る
    pub async fn new_game(&self) -> Result<(), EngineError> {
        let ((), written) = self.handle.ask(|reply| Request::NewGame { reply }).await?;
        self.handle.finish(written).await
    }

    /// 手順「終局」。`gameover` を送る。待つのは書けたことだけ（USI はこれに返す行を持たない）。
    ///
    /// **探索していないエンジンへ呼ぶ。** 探索中と `State::Stopping` の `gameover` は USI が認めないので、状態機械が断る
    pub async fn game_over(&self, result: GameResult) -> Result<(), EngineError> {
        let ((), written) = self
            .handle
            .ask(|reply| Request::GameOver { result, reply })
            .await?;
        self.handle.finish(written).await
    }

    /// エンジンが直近に出した行。**待たない**（生きているエンジンの stderr は閉じないので、読み切りを待つと
    /// 上限まで待つことになる）。終わったエンジンの最後の行は `EngineEndWatch::final_output`
    pub fn recent_output(&self) -> Option<String> {
        summarize_recent(&self.handle.diagnostics.recent_lines())
    }

    /// 閉じておらず、探索もしていない。待たない
    pub fn is_idle(&self) -> bool {
        let status = self.handle.status.borrow();
        status.end.is_none() && !status.searching
    }

    /// このプロセスの終わりを見るハンドル
    pub fn end_watch(&self) -> EngineEndWatch {
        EngineEndWatch {
            diagnostics: self.handle.diagnostics.clone(),
            status: self.handle.status.clone(),
        }
    }
}

impl EngineShutdown {
    /// 同じプロセスの `EngineShutdown` か（レジストリが起動中の置き場から外すときに比べる）
    pub fn same_process(&self, other: &EngineShutdown) -> bool {
        self.handle.inputs.same_channel(&other.handle.inputs)
    }

    /// `quit` を送る。**送れたとは限らない。**
    ///
    /// 戻り値を持たないのは、これが礼儀であって保証ではないため。
    /// 落とすことの保証は `kill_engine` の側にある。
    ///
    /// **送る前にフラグを立てる**（状態機械の R10）。`quit` を受けて終わるエンジンは `kill_engine` より先に
    /// 出力を閉じるので、立てないと「自分で終わった」に見える（`EngineEndWatch`）
    pub async fn quit(&self) {
        log::debug!(target: LOGT, "quit: sending");
        if let Ok(((), written)) = self.handle.ask(|reply| Request::Quit { reply }).await {
            let _ = self.handle.finish(written).await;
        }
    }

    /// プロセスが自分で終わるのを `limit` まで待つ。終わったら `true`。落とさない
    pub async fn wait_exit(&self, limit: Duration) -> bool {
        matches!(
            self.handle.diagnostics.wait_exit(limit).await,
            Waited::Ended(_)
        )
    }

    /// プロセスを落とす。2度目以降は何もしない。
    ///
    /// 先に状態機械を閉じ（理由は `Requested`）、待っている手順に答えを渡してから落とす。
    /// 落とすのは待ち手のタスクに頼むだけで（`EngineChild::start_kill`）、stdin のロックも
    /// 書き込みの列も通らない。**書き込みが詰まっていても落とせる。**
    /// プロセスが終わるのを見届けるのはここで、上限は `KILL_TIMEOUT`。アクターは見届けるのを待たない。
    ///
    /// `quit` は送らない。行儀よく終わらせたい呼び出し側は先に `quit` を送る
    /// （`EngineRegistry::terminate`）。
    pub async fn kill_engine(&self) {
        log::info!(target: LOGT, "kill_engine: start");
        let (reply, started) = oneshot::channel();
        if self
            .handle
            .inputs
            .send(Input::Ask(Request::Kill { reply }))
            .is_err()
        {
            log::debug!(target: LOGT, "kill_engine: the actor has already ended");
            return;
        }
        let outcome = match started.await {
            Ok(Ok(())) => self.handle.diagnostics.wait_killed(KILL_TIMEOUT).await,
            Ok(Err(answered)) => answered,
            Err(_) => {
                log::debug!(target: LOGT, "kill_engine: the actor ended before answering");
                return;
            }
        };
        match outcome {
            KillOutcome::Ended(exit) => {
                log::info!(target: LOGT, "kill_engine: done exit={exit:?}")
            }
            KillOutcome::AlreadyRequested => {
                log::debug!(target: LOGT, "kill_engine: already killed")
            }
            KillOutcome::AlreadyExited => {
                log::info!(target: LOGT, "kill_engine: the process had already exited")
            }
            KillOutcome::WatcherGone => log::warn!(
                target: LOGT,
                "kill_engine: the exit watcher is gone; the process may still be running"
            ),
            KillOutcome::TimedOut => log::error!(
                target: LOGT,
                "kill_engine: timed out waiting for the process to end — it may be left running"
            ),
        }
    }
}

/// テストだけが使うハンドルのメソッド。**本番の呼び出し側は `EngineShutdown` を持たない**（落とすのはレジストリの `EngineShutdown`）。
/// 台本のテストは `UsiProtocol` だけを受け取り（`script::spawn_protocol`）、後始末と kill の経路をここから踏む
#[cfg(test)]
impl UsiProtocol {
    /// `EngineShutdown::kill_engine` と同じリクエストを送る
    pub(crate) async fn kill_engine(&self) {
        EngineShutdown {
            handle: self.handle.clone(),
        }
        .kill_engine()
        .await
    }

    /// 書き込みの列へ入れて、書けたかを待つ。状態機械を通さない（詰まりを作るテストだけが使う）
    async fn write(&self, command: GuiCommand) -> Result<(), EngineError> {
        let ((), written) = self
            .handle
            .ask(|reply| Request::Write { command, reply })
            .await?;
        self.handle.finish(written).await
    }

    /// 子プロセスの様子を見るハンドル（落とせたかを検査する）
    fn diagnostics(&self) -> ChildDiagnostics {
        self.handle.diagnostics.clone()
    }
}

/// 出力が終わったエンジンのログの1行。終わり方と直近の出力を載せる。
///
/// **終わり方は見届けてから載せる。** stdout の EOF・stderr の EOF・プロセスの回収は
/// 別々に着くので、stdout が閉じた直後に `exit_now` を覗くと、まだ回収されていないことが
/// ある。stderr の読み切りと並べて `limit` まで待つ。待っても終わらなければ
/// `Waited::TimedOut` が載る（stdout だけを閉じて走り続けている）
async fn listen_ended_line(diagnostics: &ChildDiagnostics, limit: Duration) -> String {
    let ((), exit) = tokio::join!(
        diagnostics.settle_output(limit),
        diagnostics.wait_exit(limit)
    );
    format!(
        "listen: engine output ended exit={exit:?} last={}",
        summarize_recent(&diagnostics.recent_lines()).unwrap_or_default()
    )
}

/// 締切までの残り。尽きていたら時間切れ（`TIMED_OUT` で始まる文言）。
///
/// **`timeout` で包ませず、残りを渡して各段階に自分で締めさせる。** 包むと、上限に当たったときに
/// 中の future ごと落ちる——`registry.spawn` が返した直後だと、レジストリに載ったプロセスの ID を
/// 誰も知らないまま消える。
pub fn remaining(deadline: std::time::Instant, what: &str) -> Result<Duration, EngineError> {
    let left = deadline.saturating_duration_since(std::time::Instant::now());
    if left.is_zero() {
        return Err(EngineError::Timeout(format!("{TIMED_OUT} before {what}")));
    }
    Ok(left)
}

/// 直近の出力を1行にまとめる。失敗の理由とログに添える。
///
/// **stderr の行を先に選ぶ。** 評価関数や共有ライブラリの失敗、assert の文言はそちらに出る。
/// 着いた順の末尾だけを取ると、その後に stdout の `info` が `RECENT_IN_REASON` 行続いた
/// だけで stderr の行が消える。足りない分を stdout の末尾で埋め、選んだ行は着いた順に並べる。
///
/// **エンジンが返した文字列なので、長さと制御文字を落としてから載せる**
/// （`shown`）。素で載せると、改行を含む行1つで偽のログ行を作れる。
/// stderr の行は `stderr: ` を頭に付ける。
fn summarize_recent(lines: &[(Source, String)]) -> Option<String> {
    let latest = |wanted: Source| {
        (0..lines.len())
            .rev()
            .filter(move |&at| lines[at].0 == wanted)
    };
    let mut picked: Vec<usize> = latest(Source::Stderr).take(RECENT_IN_REASON).collect();
    let room = RECENT_IN_REASON - picked.len();
    picked.extend(latest(Source::Stdout).take(room));
    picked.sort_unstable();

    let tail: Vec<String> = picked
        .into_iter()
        .map(|at| match &lines[at] {
            (Source::Stdout, text) => shown(text, MAX_SUMMARY_LEN),
            (Source::Stderr, text) => format!("stderr: {}", shown(text, MAX_SUMMARY_LEN)),
        })
        .collect();
    (!tail.is_empty()).then(|| tail.join(" / "))
}

/// 起動の失敗の理由に添える直近の行数。多いと理由の本文が読めなくなる
const RECENT_IN_REASON: usize = 3;

/// 実プロセスで動かすテストの台本（`child::script`）を、プロトコル層に包んで起こす関数。
///
/// 上のレイヤのテストはここを通す。`child` を直に使うと、テストのためだけに
/// `tests/layering.rs` の辺（`may_use` の `child`）を本番にも開くことになる
#[cfg(all(test, unix))]
pub(crate) mod script {
    use super::{attach, UsiProtocol};
    use crate::engine::child::script::spawn_script;
    use std::path::Path;

    /// `#!/bin/sh` の台本を `dir` に置いて起こし、プロトコル層に載せる
    pub(crate) async fn spawn_protocol(dir: &Path, body: &str) -> UsiProtocol {
        attach(spawn_script(dir, body).await).0
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use machine::HIRATE;

    /// 線に出る直前の検査が、`contains_usi_breaking_char` とずれないこと。
    ///
    /// **文字を列挙しない。** 列挙すると、禁止集合を厚くしたときに検査だけが
    /// 薄いまま残る（この repo で2回起きた形）。ASCII を端から流して、
    /// 断る／通すの答えが判断そのものと一致することを見る。
    ///
    /// 見るのは文字列を持つバリアント全部。持たないもの（`Usi` / `Stop` …）は
    /// 混ぜようが無いので通ることだけテストする。
    #[test]
    fn the_queue_refuses_what_would_break_the_line() {
        let mut readable_positions = 0;
        for code in 0u32..=0x7F {
            let ch = char::from_u32(code).expect("ASCII は必ず char になる");
            let poisoned = format!("7g7f{ch}7c7d");
            let should_refuse = contains_usi_breaking_char(&poisoned);

            // 文字列を持つ命令は、行を壊す文字を持つ形では作れない（`SetOption::new`・`UsiPosition`）。
            // 作れたものは列が通す
            let carriers = [
                SetOption::new(poisoned.clone(), None),
                SetOption::new("USI_Hash", Some(poisoned.clone())),
            ];
            for carrier in carriers {
                match carrier {
                    Ok(option) => {
                        let command = GuiCommand::SetOption(option);
                        assert!(
                            !should_refuse && check_writable(&command).is_ok(),
                            "U+{code:04X} の扱いが `contains_usi_breaking_char` とずれている: {}",
                            cmd_summary(&command)
                        );
                    }
                    Err(_) => assert!(
                        should_refuse || !ch.is_ascii_graphic(),
                        "U+{code:04X} を持つ setoption を作れない"
                    ),
                }
            }
            // 読める局面の手の間に文字を混ぜる。行を壊す文字なら作れない。作れたものは列が通す
            match format!("sfen {HIRATE} moves {poisoned}").parse::<UsiPosition>() {
                Ok(position) => {
                    readable_positions += 1;
                    let command = GuiCommand::Position(position);
                    assert!(
                        !should_refuse && check_writable(&command).is_ok(),
                        "U+{code:04X} を持つ局面を作れる: {}",
                        cmd_summary(&command)
                    );
                }
                Err(_) => assert!(
                    should_refuse || !ch.is_whitespace(),
                    "U+{code:04X} で区切った2手を局面にできない"
                ),
            }
        }
        assert!(readable_positions > 0, "局面を1つも作れていない（空振り）");

        for command in [
            GuiCommand::Usi,
            GuiCommand::IsReady,
            GuiCommand::UsiNewGame,
            GuiCommand::Stop,
            GuiCommand::PonderHit,
            GuiCommand::Quit,
        ] {
            assert!(
                check_writable(&command).is_ok(),
                "文字列を持たないコマンドが断られている: {}",
                cmd_summary(&command)
            );
        }
    }

    fn recent(lines: &[(Source, &str)]) -> Vec<(Source, String)> {
        lines
            .iter()
            .map(|(source, text)| (*source, text.to_string()))
            .collect()
    }

    /// stderr の行は、後から stdout の行が続いても理由から押し出されない。
    /// 評価関数や共有ライブラリの失敗、assert の文言はそちらに出る
    #[test]
    fn a_stderr_line_is_not_pushed_out_by_later_stdout() {
        let lines = recent(&[
            (Source::Stderr, "boom"),
            (Source::Stdout, "info a"),
            (Source::Stdout, "info b"),
            (Source::Stdout, "info c"),
        ]);
        assert_eq!(
            summarize_recent(&lines).as_deref(),
            Some("stderr: boom / info b / info c"),
            "stderr を選ばないか、着いた順に並べていない"
        );
    }

    /// stderr が多ければ stderr の末尾だけ。無ければ stdout の末尾。空なら何も添えない
    #[test]
    fn the_summary_fills_from_the_latest_lines() {
        let many_stderr = recent(&[
            (Source::Stderr, "e1"),
            (Source::Stderr, "e2"),
            (Source::Stdout, "info"),
            (Source::Stderr, "e3"),
            (Source::Stderr, "e4"),
        ]);
        assert_eq!(
            summarize_recent(&many_stderr).as_deref(),
            Some("stderr: e2 / stderr: e3 / stderr: e4")
        );

        let stdout_only = recent(&[
            (Source::Stdout, "a"),
            (Source::Stdout, "b"),
            (Source::Stdout, "c"),
            (Source::Stdout, "d"),
        ]);
        assert_eq!(summarize_recent(&stdout_only).as_deref(), Some("b / c / d"));

        assert_eq!(summarize_recent(&[]), None);
    }

    /// 実プロセスでテストする。`#!/bin/sh` の台本を置いて起こす
    #[cfg(unix)]
    mod with_a_process {
        use super::*;
        use crate::engine::child::script::spawn_script;
        use std::path::Path;

        async fn protocol_for(dir: &Path, body: &str) -> UsiProtocol {
            attach(spawn_script(dir, body).await).0
        }

        /// 受けた行を `log` に書き、`usi` と `isready` に `usiok` と `readyok` を返す台本
        const LOGS_AND_ANSWERS: &str = r#"while read line; do
  echo "$line" >> log
  case "$line" in
    usi) printf 'id name Logs\nusiok\n' ;;
    isready) echo readyok ;;
  esac
done"#;

        /// `log` が `count` 行になるまで待って返す
        async fn logged_lines(dir: &Path, count: usize) -> Vec<String> {
            for _ in 0..500 {
                let lines: Vec<String> = std::fs::read_to_string(dir.join("log"))
                    .unwrap_or_default()
                    .lines()
                    .map(str::to_string)
                    .collect();
                if lines.len() >= count {
                    return lines;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            panic!("{count} 行が書かれない");
        }

        /// 名乗り・準備・新しい対局・終局の手順は、それぞれ自分の行を送る
        #[tokio::test]
        async fn each_procedure_writes_its_own_line() {
            let dir = test_support::dir::temp_dir("protocol-procedures");
            let protocol = protocol_for(&dir, LOGS_AND_ANSWERS).await;
            protocol
                .identify(Duration::from_secs(10))
                .await
                .expect("名乗る");
            protocol.prepare(&[], None, None).await.expect("準備できる");
            protocol.new_game().await.expect("書ける");
            protocol.game_over(GameResult::Win).await.expect("書ける");

            assert_eq!(
                logged_lines(&dir, 4).await,
                ["usi", "isready", "usinewgame", "gameover win"]
            );
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 準備は、書いた行をエンジンが別の名前と読む名前（語 `value` を含む）の設定だけを送らずに進む。
        /// 準備ごと断ると、その option を申告したエンジンが起動できなくなる
        #[tokio::test]
        async fn prepare_skips_only_an_option_whose_name_cannot_be_written() {
            let dir = test_support::dir::temp_dir("protocol-unwritable-name");
            let protocol = protocol_for(&dir, LOGS_AND_ANSWERS).await;
            let options = [
                SetOptionValue {
                    name: "Max value".to_string(),
                    value: "1".to_string(),
                },
                SetOptionValue {
                    name: "USI_Hash".to_string(),
                    value: "16".to_string(),
                },
            ];
            protocol
                .prepare(&options, None, None)
                .await
                .expect("準備できる");

            assert_eq!(
                logged_lines(&dir, 2).await,
                ["setoption name USI_Hash value 16", "isready"]
            );
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 書き込みが詰まっていても落とせる。**`KILL_TIMEOUT` の内に返る。**
        /// 書き込みと kill が同じロックを取り合う形にすると、詰まったときに kill も返らない
        #[tokio::test]
        async fn a_stuck_write_does_not_block_the_kill() {
            let dir = test_support::dir::temp_dir("protocol-stuck-kill");
            // stdin を一切読まない
            let protocol = protocol_for(&dir, "exec sleep 30").await;
            let big = "x".repeat(4 * 1024 * 1024);
            let writing = {
                let shared = protocol.clone();
                tokio::spawn(async move {
                    let _ = shared
                        .write(GuiCommand::SetOption(
                            SetOption::new("Big", Some(big)).expect("書ける"),
                        ))
                        .await;
                })
            };
            tokio::time::sleep(Duration::from_millis(100)).await;
            assert!(
                !writing.is_finished(),
                "詰まっていない（パイプが大きすぎる）"
            );

            tokio::time::timeout(KILL_TIMEOUT * 2, protocol.kill_engine())
                .await
                .expect("書き込みが詰まったまま kill が返らない");
            assert!(
                protocol.diagnostics().exit_now().is_some(),
                "落とせていない"
            );
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// (Q2, W1): 書き込みが上限に当たって返った直後から、届かない理由は「詰まった」（`STALLED`）で、
        /// 続くリクエストも同じ理由で断る。アクターは詰まりを写しへ書くのと詰まった書き込みに答えるのを別々に行うので、
        /// 手順が閉じたのを見ずに返ると、閉じる前の写し（`CLOSED`）を読みうる（`Handle::finish`）
        #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
        async fn a_stalled_write_is_seen_as_stalled_as_soon_as_it_returns() {
            let dir = test_support::dir::temp_dir("protocol-stalled-seen");
            // `readyok` を返した後は stdin を読まない
            let protocol = protocol_for(&dir, "read _; echo readyok; exec sleep 30").await;
            protocol
                .prepare(&[], None, Some(Duration::from_secs(10)))
                .await
                .expect("準備できる");
            let big = "x".repeat(4 * 1024 * 1024);
            let written = protocol
                .write(GuiCommand::SetOption(
                    SetOption::new("Big", Some(big)).expect("書ける"),
                ))
                .await;
            assert!(
                matches!(written, Err(EngineError::Timeout(_))),
                "詰まっていない（パイプが大きすぎる）: {written:?}"
            );

            let reason = protocol.cannot_reach().to_string();
            assert!(reason.contains(STALLED), "{reason}");
            let refused = protocol.new_game().await;
            assert!(
                matches!(&refused, Err(e) if e.to_string().contains(STALLED)),
                "{refused:?}"
            );
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// `usiok` の前に終わったエンジンの理由に、stderr の最後の行が載る。
        /// 共有ライブラリが見つからない、評価関数が読めない、はそちらに出る。
        /// 遅れて着く stderr を待つことは `child` のテストが固定する（実時計の余裕に頼らない）
        #[tokio::test]
        async fn a_startup_failure_carries_the_last_stderr_line() {
            let dir = test_support::dir::temp_dir("protocol-stderr");
            let protocol = protocol_for(
                &dir,
                "echo 'dyld: Library not loaded: libomp.dylib' >&2; exit 1",
            )
            .await;

            let error = protocol
                .identify(Duration::from_secs(10))
                .await
                .expect_err("起動が成功している");

            let text = error.to_string();
            assert!(
                text.contains("stderr: dyld: Library not loaded"),
                "理由に stderr が載っていない: {text}"
            );
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// `score` の数値が溢れた `info` と UTF-8 でない行があっても読み取りが止まらず、
        /// `usiok` まで読める
        #[tokio::test]
        async fn an_overflowing_number_does_not_end_the_reading() {
            let dir = test_support::dir::temp_dir("protocol-overflow");
            let protocol = protocol_for(
                &dir,
                r#"printf 'info score cp 99999999999999999999\n\377\376\nid name Overflow\nusiok\n'; exec sleep 30"#,
            )
            .await;

            let info = protocol
                .identify(Duration::from_secs(10))
                .await
                .expect("usiok まで読めていない");
            assert_eq!(info.name, "Overflow");
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// `kill_engine` を通さずに `UsiProtocol` を全部捨てても、プロセスは落ちる。
        /// アクターの外のタスク（読み取り、書き込みの列）がアクターへの送り手を strong で持つと、
        /// ハンドルを捨ててもアクターが終わらず、子プロセスが残る
        #[tokio::test]
        async fn dropping_the_protocol_ends_the_process() {
            let dir = test_support::dir::temp_dir("protocol-drop");
            let protocol = protocol_for(&dir, "printf 'id name Drop\\nusiok\\n'; exec cat").await;
            protocol
                .identify(Duration::from_secs(10))
                .await
                .expect("読み取りまで始まる");
            let diagnostics = protocol.diagnostics();
            drop(protocol);

            assert!(
                matches!(
                    diagnostics.wait_exit(Duration::from_secs(10)).await,
                    crate::engine::child::Waited::Ended(_)
                ),
                "捨てた protocol のプロセスが残っている"
            );
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// `readyok` を待っている最中に `UsiProtocol` を全部捨てても、プロセスは落ちる。
        /// 状態機械は `readyok` のチケットを持ったまま残る（待つ者が諦めても状態は変わらない）。アクターがチケットの残りを
        /// 理由に終わらずにいると、`readyok` を返さないエンジンでは `EngineChild` の Drop が起きずに残る
        #[tokio::test]
        async fn dropping_the_protocol_while_waiting_for_readyok_ends_the_process() {
            let dir = test_support::dir::temp_dir("protocol-drop-waiting");
            // `isready` を読んでも `readyok` を返さない（`cat` は受けた行をそのまま返す）
            let protocol = protocol_for(&dir, "printf 'id name Drop\\nusiok\\n'; exec cat").await;
            protocol
                .identify(Duration::from_secs(10))
                .await
                .expect("読み取りまで始まる");
            // `isready` を送って `readyok` を待っているところまで進める（待ちは上限で諦める）
            let waited = tokio::time::timeout(
                Duration::from_millis(200),
                protocol.prepare(&[], None, None),
            )
            .await;
            let Err(_) = waited else {
                panic!("readyok を返さないのに準備が返った");
            };
            let diagnostics = protocol.diagnostics();
            drop(protocol);

            assert!(
                matches!(
                    diagnostics.wait_exit(Duration::from_secs(10)).await,
                    crate::engine::child::Waited::Ended(_)
                ),
                "readyok を待っている間に捨てた protocol のプロセスが残っている"
            );
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 出力が終わった後のログに、終わり方が載る。stdout の EOF とプロセスの回収は
        /// 別々に着くので、EOF の直後に覗くだけだと空の回がある。
        ///
        /// **競合なので回数を取る。** 覗くだけの形に戻す変異は1回あたり1割ほどしか当たらず、
        /// 20回ではテスト5回のうち1回すり抜けた
        #[tokio::test]
        async fn the_line_after_the_output_ends_carries_the_exit() {
            for round in 0..100 {
                let dir = test_support::dir::temp_dir("protocol-exit-seen");
                let child = spawn_script(&dir, "echo x; echo e >&2; exit 3").await;
                let (tx, mut rx) = mpsc::unbounded_channel();
                assert!(child.read_stdout(move |event| {
                    tx.send(matches!(event, ReadEvent::Eof)).is_ok()
                }));
                while !rx.recv().await.expect("Eof の前に読み手が消えた") {}

                let line = listen_ended_line(&child.diagnostics(), Duration::from_secs(10)).await;
                assert!(
                    line.contains("exit=Ended(Status("),
                    "{round} 回目: 終わりを見届けずに載せている: {line}"
                );
                assert!(
                    line.contains("stderr: e"),
                    "{round} 回目: stderr の行が載っていない: {line}"
                );
                let _ = std::fs::remove_dir_all(&dir);
            }
        }

        /// `usi` の応答の `option` 行が、名前に空白を含むものも含めて定義になる。
        /// 実機のやねうら王の応答（fixture）に、名前に空白を含む1行を足して流す
        #[tokio::test]
        async fn engine_info_carries_every_declared_option() {
            let dir = test_support::dir::temp_dir("protocol-options");
            let fixture = include_str!("../../tests/fixtures/usi/yaneuraou-v900.usi.txt").replace(
                "usiok\n",
                "option name Book Path type string default a b\noption\tname Tab\ttype check default true\nusiok\n",
            );
            std::fs::write(dir.join("usi.txt"), fixture).expect("書けない");
            let protocol = protocol_for(&dir, "read _; cat usi.txt; exec sleep 30").await;

            let info = protocol
                .identify(Duration::from_secs(10))
                .await
                .expect("usiok まで読める");

            assert_eq!(info.options.len(), 41, "落とした option 行がある");
            assert!(
                info.options.iter().any(|o| o.name == "Tab"),
                "タブ区切りの行を落としている"
            );
            let book_file = info
                .options
                .iter()
                .find(|o| o.name == "BookFile")
                .expect("BookFile が無い");
            let crate::engine::types::EngineOptionType::Combo { vars, .. } = &book_file.option_type
            else {
                panic!("combo として読めていない");
            };
            assert_eq!(vars.len(), 10, "`var` の語を選択肢に混ぜている: {vars:?}");
            let spaced = info
                .options
                .iter()
                .find(|o| o.name == "Book Path")
                .expect("空白入りの名前を落としている");
            assert_eq!(spaced.default_value.as_deref(), Some("a b"));
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// `usiok` の後に出た `option` 行は、`usi` への応答ではないので定義に入らない
        #[tokio::test]
        async fn option_lines_after_usiok_are_not_declared() {
            let dir = test_support::dir::temp_dir("protocol-options-late");
            std::fs::write(
                dir.join("usi.txt"),
                include_str!("../../tests/fixtures/usi/yaneuraou-v900.usi.txt"),
            )
            .expect("書けない");
            let protocol = protocol_for(
                &dir,
                "read _; cat usi.txt; echo 'option name Late type check default true'; exec sleep 30",
            )
            .await;

            let info = protocol
                .identify(Duration::from_secs(10))
                .await
                .expect("読める");
            assert_eq!(info.options.len(), 39);
            assert!(
                info.options.iter().all(|o| o.name != "Late"),
                "`usiok` の後の行を定義に入れている"
            );
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// `identify` を同時に2本呼んでも、どちらも（その後のキャッシュも）全部の定義を持つ
        #[tokio::test]
        async fn concurrent_engine_info_requests_share_every_option() {
            let dir = test_support::dir::temp_dir("protocol-options-join");
            std::fs::write(
                dir.join("usi.txt"),
                include_str!("../../tests/fixtures/usi/yaneuraou-v900.usi.txt"),
            )
            .expect("書けない");
            let protocol = protocol_for(&dir, "read _; cat usi.txt; exec sleep 30").await;

            let (a, b) = tokio::join!(
                protocol.identify(Duration::from_secs(10)),
                protocol.identify(Duration::from_secs(10)),
            );
            let cached = protocol.identify(Duration::from_secs(10)).await;
            for info in [a, b, cached] {
                assert_eq!(info.expect("読める").options.len(), 39);
            }
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// (Q0, L3): `usiok` までに `id name` が無いエンジンは `NO_ID_NAME` で断る。
        ///
        /// **出力が終わった回（`usiok` の前に終わった）と分ける。** 名乗らないエンジンは
        /// 設定の誤り（USI エンジンではないファイル）で、終わったエンジンは起動の失敗。
        /// 呼び出し側は綴りの先頭で種類を分ける（`start_failure`）
        #[tokio::test]
        async fn an_engine_without_a_name_is_refused_with_no_id_name() {
            let dir = test_support::dir::temp_dir("protocol-no-id-name");
            let protocol =
                protocol_for(&dir, "printf 'id author Nobody\\nusiok\\n'; exec sleep 30").await;

            let error = protocol
                .identify(Duration::from_secs(10))
                .await
                .expect_err("名乗らないエンジンを通している");
            assert!(
                matches!(&error, EngineError::StartupFailed(detail) if detail.reason == StartupReason::NoIdName),
                "`NO_ID_NAME` で断っていない: {error}"
            );
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// (Q3, R8): 探索中にハンドル（`UsiProtocol` と `Search`）を全部捨てても、プロセスは落ちる。
        ///
        /// **台本は探索中に stdin を読まない。** 読んでいると、捨てたときに閉じた stdin で
        /// 台本が自分から終わり、こちらが落としたかどうかを見ないまま通る
        /// （`dropping_the_protocol_ends_the_process` の `cat` はそちらで終わる）。
        /// `Search` を捨てるとアクターへ `stop` を頼むだけで、アクターを生かすものは残らない
        #[tokio::test]
        async fn dropping_the_protocol_during_a_search_ends_the_process() {
            let dir = test_support::dir::temp_dir("protocol-drop-searching");
            let protocol = protocol_for(
                &dir,
                r#"while read line; do
  case "$line" in
    usi) printf 'id name Drop\nusiok\n' ;;
    isready) echo readyok ;;
    go*) echo 'info depth 1 score cp 0 pv 7g7f'; exec sleep 30 ;;
  esac
done"#,
            )
            .await;
            protocol
                .identify(Duration::from_secs(10))
                .await
                .expect("名乗る");
            protocol
                .prepare(&[], None, Some(Duration::from_secs(10)))
                .await
                .expect("準備できる");
            let protocol = Arc::new(protocol);
            let mut search = protocol
                .search(
                    HIRATE.to_string(),
                    GoParams {
                        infinite: true,
                        ..GoParams::default()
                    },
                )
                .await
                .expect("探索を始められる");
            // `info` が届けば、台本は `go` を読んで探索（stdin を読まない形）に入っている
            let line = tokio::time::timeout(Duration::from_secs(10), search.next_line())
                .await
                .expect("go の後の info が来ない");
            assert!(
                matches!(line, Ok(Some(SearchLine::Info(_)))),
                "info の前に探索が終わった: {line:?}"
            );
            let diagnostics = protocol.diagnostics();
            drop(search);
            drop(protocol);

            assert!(
                matches!(
                    diagnostics.wait_exit(Duration::from_secs(10)).await,
                    crate::engine::child::Waited::Ended(_)
                ),
                "探索中に捨てた protocol のプロセスが残っている"
            );
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// `stop` に `bestmove` を返さない探索の `LateAnswer` を持ったままハンドルを全部捨てても、プロセスは落ち、
        /// `LateAnswer` は落とした理由（`GONE`）で返る。`LateAnswer` がアクターへの送り手を持つと、アクターが終わらず
        /// プロセスが残る
        #[tokio::test]
        async fn a_late_answer_does_not_keep_a_dropped_engine_alive() {
            let dir = test_support::dir::temp_dir("protocol-drop-late");
            // `go` の後は stdin を読まない（`stop` に `bestmove` を返さない。閉じた stdin で自分から終わらない）
            let protocol = protocol_for(
                &dir,
                r#"while read line; do
  case "$line" in
    isready) echo readyok ;;
    go*) echo 'info depth 1 score cp 0 pv 7g7f'; exec sleep 30 ;;
  esac
done"#,
            )
            .await;
            protocol
                .prepare(&[], None, Some(Duration::from_secs(10)))
                .await
                .expect("準備できる");
            let mut search = protocol
                .search(
                    HIRATE.to_string(),
                    GoParams {
                        infinite: true,
                        ..GoParams::default()
                    },
                )
                .await
                .expect("探索を始められる");
            let line = tokio::time::timeout(Duration::from_secs(10), search.next_line())
                .await
                .expect("go の後の info が来ない");
            assert!(
                matches!(line, Ok(Some(SearchLine::Info(_)))),
                "info の前に探索が終わった: {line:?}"
            );
            let search::StopAnswer::Unanswered(late) =
                search.stop(Duration::from_millis(100)).await
            else {
                panic!("答えない台本が止めに答えた");
            };
            let diagnostics = protocol.diagnostics();
            drop(protocol);

            assert!(
                matches!(
                    diagnostics.wait_exit(Duration::from_secs(10)).await,
                    crate::engine::child::Waited::Ended(_)
                ),
                "LateAnswer を持っている間、捨てた protocol のプロセスが残っている"
            );
            let answered = tokio::time::timeout(Duration::from_secs(5), late.wait())
                .await
                .expect("落ちたのに LateAnswer が返らない");
            assert!(
                matches!(&answered, Err(EngineError::CommunicationFailed(detail)) if detail.to_string().contains(GONE)),
                "{answered:?}"
            );
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
    /// 性能の基準線（M1 は `info` の流れの遅れ、M2 は停止から `bestmove` までの時間）。**合否は見ない。** 測って印字するだけ。
    ///
    /// `cargo test --lib engine::protocol::tests::baseline -- --ignored --nocapture` で走らせ、
    /// 値は `research/engines/usi-measurements.md` に足す。CI の時間に入れないので `#[ignore]`。
    ///
    /// 測るのは呼び出し側から見た時間。台本は返す行をファイルから `cat` で流すので、書く速さは
    /// 作り直しの前後で変わらず、差は取り次ぎの側に出る
    #[cfg(unix)]
    mod baseline {
        use super::*;
        use crate::engine::child::script::spawn_script;
        use std::time::Instant;

        /// M1 の `info` の行数
        const INFO_LINES: usize = 2000;

        /// `go` を受けたら `go.txt` を、`stop` を受けたら `stop.txt` を流す台本
        const BODY: &str = r#"while read line; do
  case "$line" in
    usi) printf 'id name Baseline\nusiok\n' ;;
    isready) echo readyok ;;
    'go infinite') ;;
    go*) cat go.txt ;;
    stop) cat stop.txt ;;
  esac
done"#;

        async fn ready(dir: &std::path::Path) -> Arc<UsiProtocol> {
            let mut go = String::new();
            for i in 0..INFO_LINES {
                go.push_str(&format!(
                    "info depth {} seldepth {} multipv 1 score cp {} nodes {} nps 1000000 time {} pv 7g7f 3c3d 2g2f 8c8d\n",
                    i % 30 + 1,
                    i % 30 + 3,
                    i % 200,
                    i * 1000,
                    i
                ));
            }
            go.push_str("bestmove 7g7f ponder 3c3d\n");
            std::fs::write(dir.join("go.txt"), go).expect("書けない");
            std::fs::write(dir.join("stop.txt"), "bestmove 7g7f\n").expect("書けない");

            let (protocol, _shutdown) = attach(spawn_script(dir, BODY).await);
            protocol
                .identify(Duration::from_secs(10))
                .await
                .expect("名乗る");
            protocol
                .prepare(&[], None, Some(Duration::from_secs(10)))
                .await
                .expect("準備できる");
            Arc::new(protocol)
        }

        /// `search` に `bestmove` が来るまで待つ
        async fn until_bestmove(search: &mut search::Search) {
            loop {
                let line = tokio::time::timeout(Duration::from_secs(10), search.next_line())
                    .await
                    .expect("`bestmove` が来ない")
                    .expect("`bestmove` の前に探索が閉じた")
                    .expect("`bestmove` の後に待っている");
                if matches!(line, SearchLine::BestMove(_)) {
                    return;
                }
            }
        }

        /// 中央値・最小・最大をミリ秒で印字する
        fn report(name: &str, mut samples: Vec<Duration>) {
            samples.sort();
            let ms = |d: Duration| d.as_secs_f64() * 1000.0;
            println!(
                "{name}: n={} median={:.2}ms min={:.2}ms max={:.2}ms",
                samples.len(),
                ms(samples[samples.len() / 2]),
                ms(samples[0]),
                ms(samples[samples.len() - 1])
            );
        }

        /// M1: 手順「探索」を呼んでから（`position` と `go` を送る）、`info` 2000行の後の `bestmove` を呼び出し側が受け取るまで。5回
        #[tokio::test(flavor = "multi_thread")]
        #[ignore = "性能の基準線。CI の時間に入れない"]
        async fn m1_info_stream_latency() {
            let dir = test_support::dir::temp_dir("baseline-m1");
            let protocol = ready(&dir).await;
            let mut samples = Vec::new();
            for _ in 0..5 {
                let started = Instant::now();
                let mut search = protocol
                    .search(
                        HIRATE.to_string(),
                        GoParams {
                            byoyomi: Some(Duration::from_secs(1)),
                            ..GoParams::default()
                        },
                    )
                    .await
                    .expect("探索を始められる");
                until_bestmove(&mut search).await;
                samples.push(started.elapsed());
            }
            report("M1", samples);
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// M2: 探索中に止める手順（`stop`）を呼んでから、返った `bestmove` を呼び出し側が受け取るまで。20回
        #[tokio::test(flavor = "multi_thread")]
        #[ignore = "性能の基準線。CI の時間に入れない"]
        async fn m2_stop_to_bestmove_latency() {
            let dir = test_support::dir::temp_dir("baseline-m2");
            let protocol = ready(&dir).await;
            let mut samples = Vec::new();
            for _ in 0..20 {
                let search = protocol
                    .search(
                        HIRATE.to_string(),
                        GoParams {
                            infinite: true,
                            ..GoParams::default()
                        },
                    )
                    .await
                    .expect("探索を始められる");
                let started = Instant::now();
                let answer = search.stop(Duration::from_secs(10)).await;
                assert!(
                    matches!(answer, search::StopAnswer::Answered(_)),
                    "{answer:?}"
                );
                samples.push(started.elapsed());
            }
            report("M2", samples);
            protocol.kill_engine().await;
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}
