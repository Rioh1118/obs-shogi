//! 検討に使うエンジン1本がどれかを決め、その上で探索を回す。
//!
//! 起動は要求の番号（`Request`）で順序を持ち、新しい要求が来たら前の起動を取り消す。
//! 起こして設定を送る手順そのものは `analysis::start` が持つ。
//! 検討のセッション（同時に1つ）を持ち、始めるか・貸すかを決める。結果をどこへ流すかは知らない（`coordinator`）。

use crate::engine::candidates::{apply_info_params, UpdatePacer, UPDATE_INTERVAL};

use super::start::{self, cancelled_start};
use crate::engine::pool::{keeps_heavy_values, Applied, EnginePool, Origin, Parked, Role};
use crate::engine::protocol::search::{LateAnswer, MateAnswer, Search, SearchLine, StopAnswer};
use crate::engine::protocol::{contains_usi_breaking_char, EngineEndWatch, UsiProtocol};
use crate::engine::registry::{EngineId, EngineProcess, EngineRegistry};
use crate::engine::start_input::{validate_input, StartInput, EVAL_STAT_TIMEOUT};
use crate::engine::types::*;
use oxshogi_usi::{Checkmate, GoParams};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{mpsc, oneshot, watch, Mutex, OwnedRwLockWriteGuard, RwLock};
use tokio_util::sync::CancellationToken;

const LOGT: &str = "obs_shogi::engine::analysis::analyzer";

/// `stop` を送ってから `bestmove` を待つ上限。
///
/// 超えたらセッションは返すが、**`bestmove` が返るまで次の `position` と `go` を通さない**
/// （`EngineAnalyzer::unanswered`）。探索中のエンジンへ重ねると、やねうら王は `stop` に `bestmove` を
/// 返さず、`quit` でも終わらなくなる（`research/engines/usi-measurements.md`）。
///
/// **対局側の `game::search::SEARCH_STOP_GRACE` とは別物。** 値も違う（あちらは5秒）。
/// 同じ綴りにすると `grep` で2つ当たり、doc がどちらを指すのか読み手に分からない。
/// あちらは捨てる `bestmove` を待つ猶予で、`SETTLE_TIMEOUT` との大小が
/// `the_watchdogs_are_ordered` に固定してある。こちらは誰とも突き合わせていない。
const ANALYSIS_STOP_GRACE: Duration = Duration::from_secs(3);

/// 無限の検討のストリームが流すもの。
///
/// **結果と終わり方を1本の列で運ぶ。** 終わり方を別の経路で知らせると、最後の結果との
/// 順序を2本で揃えることになる。列が `Finished` を流さずに閉じたら、止められたか
/// プロセスが終わったか（どちらも別の経路が知っている）
#[derive(Debug)]
enum AnalysisStreamItem {
    /// 途中経過
    Update(AnalysisResult),
    /// エンジンが自分で `bestmove` を返した。止めた探索の `bestmove` は流れない
    /// （`Search::stop` が受けて捨てる）
    Finished(AnalysisResult),
}

/// 止めるリクエストへ答える。止めるものが無かった回と、届かなかった回は「止まった」と答える
/// （`EngineAnalyzer::stop_search` の doc）。頼んだ者が居なければ何もしない
fn answer_stop_request(reply: Option<StopReply>, stopped: &Result<StopOutcome, EngineError>) {
    let outcome = match stopped {
        Ok(outcome) => *outcome,
        Err(e) => {
            log::debug!(target: LOGT, "stop: answered as stopped: {e}");
            StopOutcome::Stopped
        }
    };
    if let Some(reply) = reply {
        let _ = reply.send(outcome);
    }
}

/// `stop` に上限まで `bestmove` を返さなかった探索の、遅れた `bestmove` を待ってから `unanswered` を下ろす。
/// 出力が終わった回も下ろす（落としたプロセスには、もう次の `go` を書かない）
async fn wait_for_late_answer(late: LateAnswer, unanswered: Arc<watch::Sender<bool>>) {
    match late.wait().await {
        Ok(()) => log::info!(target: LOGT, "stop: the engine answered late"),
        Err(e) => log::debug!(target: LOGT, "stop: ended before a late answer: {e}"),
    }
    unanswered.send_replace(false);
}

/// 検討に使うエンジン1本の起動と探索
///
/// 検討が使うエンジンは、対局が使うものと同じレジストリ（`EngineRegistry`）に載る。
/// ここが持つのは「そのうちどれが検討用か」だけ。
pub struct EngineAnalyzer {
    registry: Arc<EngineRegistry>,
    /// `engine_id` から外したプロセスを待機させ、次の起動で借りる先（`pool`）
    pool: Arc<EnginePool>,

    /// 走っている検討の `session_id`。この1つをセッションと呼ぶ（doc とフロントも同じ語を使う）。
    ///
    /// **「検討中か」を表す欄は別に持たない。** 走っているかどうかは、ここに居るかどうかで表す。
    /// 欄にすると同じことを2通りで表すことになり、片方だけ動いたとき（居るのに `false`、消えたのに
    /// `true`）を誰も検出できない。終わったセッションは消す
    active_session: Arc<RwLock<Option<String>>>,

    /// `stop` に返る `bestmove` が上限（`ANALYSIS_STOP_GRACE`）までに来なかった。**立っている間は `position` と `go` を通さない。**
    ///
    /// 立てるのは止める手順（`stop_within_grace`）で、下ろすのはそれが起こしたタスクが遅れた `bestmove`
    /// （`LateAnswer`）を待ち終えたときと、プロセスを落としたとき。
    /// `Sender` なのは、`watch_answered` が遅れた `bestmove` を待つため。
    unanswered: Arc<watch::Sender<bool>>,

    /// どのプロセスを検討に載せているかと、それに付く状態。**一緒に正しくなければならない欄を、この1つのロックに置く**
    ///
    /// **世代を Rust の側に持つ。** 起動中のプロセスは `usiok` と `readyok` を待つ間
    /// `engine_id` に居ないので、止める・切り替える呼び出しは ID では届かない。
    /// ここの取り消しの欄を立てれば、起動中のプロセスも落ちる。起動が `engine_id` へ書くのは
    /// `publish` を通して、世代が最新のときだけ
    startup: Arc<Mutex<Startup>>,

    /// 進行中の起動が終わるのを待たせる。起動（`start_engine`）は世代を上げた後に書き手として取り、返るまで持つ。
    /// 局面を受けて読む開始（`wait_started`）は読み手として取る。取り消された起動はすぐ返るので、次の起動を待たせない
    start_gate: Arc<RwLock<()>>,
}

#[derive(Default)]
struct Startup {
    /// 検討に載せているプロセス
    engine_id: Option<EngineId>,
    /// 読む局面。`go` の直前にだけ線に書く（`set_position`）
    current_position: Option<String>,
    /// 走っている探索へ、止めるリクエストを渡すチャネルの送り手。
    ///
    /// **探索（`Search`）を持つのは探索を回す側**（`run_infinite_search`）で、ここはリクエストを渡すだけ。**`Some` は「走っている」を意味しない。**
    /// 探索が自分で終わっても送り手は残り、終わった探索へのリクエストは送れずに返る（止めるものが無かったと読む）
    search_stop: Option<oneshot::Sender<StopReply>>,
    generation: u64,
    cancel: Option<CancellationToken>,
    /// これまでに受けた起動・停止の要求のうち最も新しい番号（`Request`）
    latest_request: Request,
    /// `engine_id` に載せたプロセスを起動した要求の番号。`stop` に `bestmove` が返らないという知らせに載せる
    /// （`EngineAnalyzer::started_by`）
    started_by: Request,
    /// `engine_id` に載せたプロセスを起こした設定と、そのときの起動の結果。
    /// 同じ設定の起動を、プロセスを起こし直さずに返すのに使う（`reuse_loaded`）
    started_with: Option<StartedWith>,
}

/// 起動済みのプロセスを起こした設定
struct StartedWith {
    engine_path: String,
    /// 起こした設定。同じ設定かを比べるのと、対局へ貸した後に起こし直すのに使う（`refill`）
    input: StartInput,
    outcome: StartOutcome,
    /// 待機させるときに要るもの（`pool::Parked`）
    origin: Origin,
    applied: Applied,
}

/// 対局へ貸した後に起こし直す起動（`EngineAnalyzer::lend_idle` が返し、`refill` が受ける）。
/// 起動のロック（`start_gate`）を持っているので、捨てるまで局面を受けて読む開始を待たせる
pub struct Refill {
    generation: u64,
    cancel: CancellationToken,
    /// 起こし直したプロセスを載せる番号。貸す前の起動と同じ（フロントは新しい起動を頼んでいない）
    pub request: Request,
    engine_path: String,
    input: StartInput,
    _gate: OwnedRwLockWriteGuard<()>,
}

impl Startup {
    /// `request` が既に受けた要求より古いか。**同じ番号は古くない**（`Request`）
    fn is_superseded(&self, request: Request) -> bool {
        request < self.latest_request
    }
}

/// フロントが起動・停止を撃つたびに上げる番号（`provider.tsx` の `seqRef`）。
///
/// **順序の出典はフロントの1箇所にする。** Tauri の async コマンドは別々のタスクで走り、
/// `startup` のロックに着く前に別の `await` を挟む（`coordinator.rs` の `close_leftover_session` /
/// `stop_all_sessions`）。後から撃った要求が先にロックを取ると、Rust の世代の順が逆転し、
/// フロントが捨てた古い起動が `engine_id` に載って、新しい要求のほうが取り消される。
/// 番号が最新より古い要求は、何もせずに断る。
///
/// **同じ番号は断らない。** 申告の取得の番号（`probe::ProbeRequest`）は同じ番号も断るが、
/// あちらは後始末で番号を見て自分を見分けるため。こちらの後始末は Rust の世代
/// （`Startup::generation`）で見分けるので、同じ番号が2度来ても前の起動の欄を外さない
pub type Request = u64;

/// 止めるリクエストへの答えを返す送り手（`EngineAnalyzer::stop_search` が待つ）
type StopReply = oneshot::Sender<StopOutcome>;

/// 検討のエンジンが使えるか（`EngineAnalyzer::readiness`）
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Readiness {
    /// 起動を終えてレジストリに居る
    Loaded,
    /// まだ載っていないが、起動が進んでいる
    Starting,
    /// 載っておらず、起動も進んでいない
    Absent,
}

/// 名指しでセッションを閉じた結果（`EngineAnalyzer::close_session`）
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SessionEnd {
    /// 閉じた
    Ended,
    /// セッションは無かった（エンジンが落ちて先に消えた、など）
    AlreadyGone,
    /// 別のセッションが走っている。触っていない
    NotRunning,
}

/// 1つのセッションの結果の列。**セッションが消えたら流さない**（消えたセッションの結果は誰のものでもない）
pub struct SessionStream {
    session_id: String,
    receiver: mpsc::UnboundedReceiver<AnalysisStreamItem>,
    active: Arc<RwLock<Option<String>>>,
}

impl SessionStream {
    pub fn session_id(&self) -> &str {
        &self.session_id
    }

    /// 次に流す結果。列が終わったらセッションを閉じて `None`。
    ///
    /// 受け取りは続ける——`receiver` を落としても `run_infinite_search` が配り先を失うだけで、得るものが無い
    pub async fn next(&mut self) -> Option<SessionItem> {
        while let Some(item) = self.receiver.recv().await {
            match item {
                AnalysisStreamItem::Update(result) => {
                    if self.active.read().await.as_deref() == Some(self.session_id.as_str()) {
                        return Some(SessionItem::Update(self.update(result)));
                    }
                }
                // **セッションを消してから知らせる。** 知らせてから消すと、受け取ったフロントの次の
                // 開始が `open_session` に断られる区間ができる。
                //
                // セッションが無いなら `stop` に返った `bestmove`（止める経路はセッションを消してから `stop` を送る）
                AnalysisStreamItem::Finished(result) => {
                    if clear_if_active(&self.active, &self.session_id).await {
                        return Some(SessionItem::Complete(self.update(result)));
                    }
                }
            }
        }
        // **セッションごと消す。** 居ること自体が「走っている」なので、
        // 終わったセッションを残すと `open_session` が以後ずっと断る。
        //
        // プロセスが終わった回もここを通る。フロントへの知らせは `coordinator` の `watch_engine_end` が持つ
        clear_if_active(&self.active, &self.session_id).await;
        None
    }

    fn update(&self, result: AnalysisResult) -> AnalysisUpdate {
        AnalysisUpdate {
            session_id: self.session_id.clone(),
            result,
        }
    }
}

/// セッションの列が流すもの
#[derive(Debug)]
pub enum SessionItem {
    /// 途中経過
    Update(AnalysisUpdate),
    /// エンジンが自分で探索を終えた
    Complete(AnalysisUpdate),
}

/// `session_id` が走っているセッションならそれを消し、`true` を返す。別のセッションには触らない
async fn clear_if_active(active: &RwLock<Option<String>>, session_id: &str) -> bool {
    let mut active = active.write().await;
    if active.as_deref() == Some(session_id) {
        *active = None;
        true
    } else {
        false
    }
}

/// `session_id` を作る。接頭辞はログで探索の種類を見分けるため（今は無限の探索だけ）
pub(super) fn new_session_id() -> String {
    format!("infinite_{}", uuid::Uuid::new_v4())
}

impl EngineAnalyzer {
    pub fn new(registry: Arc<EngineRegistry>, pool: Arc<EnginePool>) -> Self {
        Self {
            registry,
            pool,
            active_session: Arc::new(RwLock::new(None)),
            unanswered: Arc::new(watch::channel(false).0),
            startup: Arc::new(Mutex::new(Startup::default())),
            start_gate: Arc::new(RwLock::new(())),
        }
    }

    /// 進行中の起動が終わる（載せた、失敗した、取り消された）まで待つ。起動していなければすぐ返る
    pub async fn wait_started(&self) {
        drop(self.start_gate.read().await);
    }

    /// レジストリに居るプロセス（待機中のものも含む）
    #[cfg(unix)]
    #[cfg(test)]
    pub async fn process_ids(&self) -> Vec<EngineId> {
        self.registry.ids().await
    }

    /// 検討のエンジンが使えるか。載っていなければ、起動が進んでいるかで分ける
    pub async fn readiness(&self) -> Readiness {
        if self.protocol().await.is_ok() {
            Readiness::Loaded
        } else if self.start_gate.try_read().is_err() {
            // `start_gate` を誰かが書き手として持っている（対局へ貸した後の起こし直しを含む）
            Readiness::Starting
        } else {
            Readiness::Absent
        }
    }

    /// 載せているプロセスの ID（テストが載せ替えを見る）
    #[cfg(test)]
    pub async fn held_id(&self) -> Option<EngineId> {
        self.startup.lock().await.engine_id.clone()
    }

    /// 載せているプロセスの終わりを待つ future。起動していなければ `None`。
    ///
    /// future は、終わったときにまだ載せていれば終わり方とハンドルを返し、外した後なら `None` を返す。
    /// **外したプロセスの終わりは知らせないため。** 対局へ貸したプロセスは、検討が同じ番号のまま別のプロセスを
    /// 載せ直している。知らせると、フロントは今のエンジンが終わったと読む
    pub async fn watch_held_end(
        &self,
    ) -> Option<
        impl std::future::Future<Output = Option<(EngineEnd, EngineEndWatch)>> + Send + 'static,
    > {
        let id = self.startup.lock().await.engine_id.clone()?;
        let process = self.registry.get(&id).await?;
        let mut watch = process.protocol().end_watch();
        let startup = Arc::clone(&self.startup);
        Some(async move {
            let end = watch.wait().await;
            if startup.lock().await.engine_id.as_deref() != Some(id.as_str()) {
                log::debug!(target: LOGT, "engine {id} ended after it was let go");
                return None;
            }
            Some((end, watch))
        })
    }

    /// 載せているプロセスを対局へ貸す。**セッションが無く、探索しておらず、`stop` に `bestmove` を返していて、ほかの起動が進んでいないときだけ。**
    /// `origin` が同じで `fits` を満たさなければ貸さない。
    ///
    /// 貸したら同じ設定で起こし直す世代を始め、その起動のロック（`start_gate`）を持ったまま返す。返した `Refill` を
    /// `refill` に渡すまで、局面を受けて読む開始（`wait_started`）はその起動を待つ。ロックを取れなければ（起動か開始の途中）貸さない
    pub async fn lend_idle(
        &self,
        origin: &Origin,
        fits: &(dyn Fn(&Parked) -> bool + Send + Sync),
    ) -> Option<(Parked, Refill)> {
        let gate = Arc::clone(&self.start_gate).try_write_owned().ok()?;
        if self.active_session.read().await.is_some() {
            return None;
        }
        let mut startup = self.startup.lock().await;
        if startup.cancel.is_some() || *self.unanswered.borrow() {
            return None;
        }
        let started_with = startup.started_with.as_ref()?;
        if started_with.origin != *origin {
            return None;
        }
        let id = startup.engine_id.clone()?;
        let process = self.registry.get(&id).await?;
        if !process.protocol().is_idle() {
            return None;
        }
        let parked = Parked {
            process,
            origin: started_with.origin.clone(),
            role: Role::Analysis,
            applied: started_with.applied.clone(),
            after_game: false,
        };
        if !fits(&parked) {
            return None;
        }
        let started_with = startup.started_with.take()?;
        startup.engine_id = None;
        startup.current_position = None;
        startup.generation += 1;
        let cancel = CancellationToken::new();
        startup.cancel = Some(cancel.clone());
        log::info!(target: LOGT, "lend_idle: lent {id} to a game; starting another");
        let refill = Refill {
            generation: startup.generation,
            cancel,
            request: startup.started_by,
            engine_path: started_with.engine_path,
            input: started_with.input,
            _gate: gate,
        };
        Some((parked, refill))
    }

    /// 対局へ貸した後に、同じ設定で検討のエンジンを載せ直す。番号は貸す前の起動のもの（`Refill::request`）。
    /// 間に次の起動か `shutdown` が来れば、それが取り消す
    pub async fn refill(&self, refill: Refill) -> Result<StartOutcome, EngineError> {
        let Refill {
            generation,
            cancel,
            request,
            engine_path,
            input,
            _gate,
        } = refill;
        self.start_from(generation, cancel, &engine_path, &input, request)
            .await
    }

    /// 検討用のエンジンを起動し、設定を送って `readyok` まで待つ。**1つの呼び出しで通す。**
    ///
    /// 同じ設定で起こしたプロセスが使えるなら、起こし直さずにそのときの結果を返す（`reuse_loaded`。要求の番号もそこで受ける）。
    /// それ以外は、前の起動が進行中なら取り消し、起動済みのエンジンは待機させてから（`take_over`）、待機している
    /// プロセスを借りて合わせ直す（`borrow`）。借りられなければ起こす。値だけが違う設定へ移るときは、待機させた
    /// 同じプロセスをすぐ借りるので、起こし直さない。
    /// 待っている間に `shutdown` か次の `start_engine` が来たら、起動中の
    /// プロセスも落として `Cancelled` で返る。`readyok` を待つ上限は置かない（DNN 系の初回の
    /// 読み込みに上限を置けない）——止める経路はこの取り消しで担保する。
    ///
    /// 値だけで断れる設定（`setup::validate_options`）は、プロセスを起こす前に断る。
    /// **前の起動と起動済みのエンジンは、断る回も落とす**——起動の要求は「いまの設定で
    /// 動かす」なので、断った設定の前のエンジンを残すと、フロントの失敗と並んで動き続ける。
    /// `request` が既に受けた要求より古ければ、何もせずに `Cancelled`（`Request`）。
    pub async fn start_engine(
        &self,
        engine_path: &str,
        input: &StartInput,
        request: Request,
    ) -> Result<StartOutcome, EngineError> {
        if let Some(outcome) = self.reuse_loaded(engine_path, input, request).await {
            log::debug!(target: LOGT, "start_engine: reused the started_with engine");
            return Ok(outcome);
        }
        let Some((generation, cancel)) = self.begin_start(request).await else {
            return Err(superseded_request());
        };
        let _gate = self.start_gate.write().await;
        self.start_from(generation, cancel, engine_path, input, request)
            .await
    }

    /// 世代 `generation` の起動として、待機しているプロセスを借りるか起こして載せる。起動のロック（`start_gate`）を持って呼ぶこと
    async fn start_from(
        &self,
        generation: u64,
        cancel: CancellationToken,
        engine_path: &str,
        input: &StartInput,
        request: Request,
    ) -> Result<StartOutcome, EngineError> {
        // **前の起動を取り消してから断る。** 利用者は既に別の設定へ移っている。
        // 断るだけにすると、前の起動が進んで `engine_id` に載り、フロントの失敗と並ぶ
        if let Err(e) = validate_input(input) {
            let mut startup = self.startup.lock().await;
            if startup.generation == generation {
                startup.cancel = None;
            }
            return Err(e);
        }

        let origin = Origin::read(
            engine_path,
            None,
            input.eval_path.as_deref(),
            input.book.as_ref(),
            EVAL_STAT_TIMEOUT,
        )
        .await;
        if let Some(outcome) = self
            .borrow(engine_path, input, &origin, generation, request, &cancel)
            .await?
        {
            return Ok(outcome);
        }

        let started = start::start(&self.registry, engine_path, input, &cancel).await;
        let (process, warnings, applied) = match started {
            Ok(started) => (started.process, started.warnings, started.applied),
            // **取り消された後の失敗は取り消しとして返す。** 取り消しは待ちとしか競わないので、
            // 起こす段階や書き込みで折れた起動は、止めた後でも本物の失敗の顔で返ってくる。
            // 利用者が既に離れた起動に「起動できませんでした」を出さない
            Err(e) if cancel.is_cancelled() => {
                log::debug!(target: LOGT, "start_engine: failed after it was cancelled: {e}");
                return Err(cancelled_start());
            }
            Err(e) => return Err(e),
        };
        let info = self.publish(generation, request, process).await?;
        let outcome = StartOutcome { info, warnings };
        self.remember(generation, engine_path, input, &outcome, origin, applied)
            .await;
        Ok(outcome)
    }

    /// 待機しているプロセスを借り、`input` へ合わせ直して載せる。借りられないか合わせ直せなければ `None`
    /// （呼び出し側が起こす。使い回したせいで、起こせば通った起動を失敗させない）
    async fn borrow(
        &self,
        engine_path: &str,
        input: &StartInput,
        origin: &Origin,
        generation: u64,
        request: Request,
        cancel: &CancellationToken,
    ) -> Result<Option<StartOutcome>, EngineError> {
        let bound = |parked: &Parked| {
            start::bind_for(
                &parked.process.info.options,
                input,
                origin.eval_target(),
                parked.applied.book_path_support,
            )
        };
        let fits = |parked: &Parked| keeps_heavy_values(parked, &bound(parked).options);
        let Some(parked) = self.pool.take(Role::Analysis, origin, fits).await else {
            return Ok(None);
        };
        let bound = bound(&parked);
        let mut warnings = bound.warnings;
        warnings.extend(parked.applied.load_warnings.iter().cloned());
        let id = parked.process.id.clone();
        let parked = match self
            .pool
            .refit(parked, Role::Analysis, bound.options, None, cancel)
            .await
        {
            Ok(parked) => parked,
            Err(_) if cancel.is_cancelled() => return Err(cancelled_start()),
            Err(e) => {
                log::warn!(target: LOGT, "start_engine: could not reuse_loaded {id}; starting another: {e}");
                return Ok(None);
            }
        };
        log::info!(target: LOGT, "start_engine: reused {id}");
        let info = self
            .publish(generation, request, Arc::clone(&parked.process))
            .await?;
        let outcome = StartOutcome { info, warnings };
        self.remember(
            generation,
            engine_path,
            input,
            &outcome,
            parked.origin,
            parked.applied,
        )
        .await;
        Ok(Some(outcome))
    }

    /// 載せたプロセスを起こした設定を覚える（`reuse_loaded` と、待機させるときに使う）。世代が古ければ何もしない
    async fn remember(
        &self,
        generation: u64,
        engine_path: &str,
        input: &StartInput,
        outcome: &StartOutcome,
        origin: Origin,
        applied: Applied,
    ) {
        let mut startup = self.startup.lock().await;
        if startup.generation == generation {
            startup.started_with = Some(StartedWith {
                engine_path: engine_path.to_string(),
                input: input.clone(),
                outcome: outcome.clone(),
                origin,
                applied,
            });
        }
    }

    /// 同じ設定で起こしたプロセスが生きていて、探索しておらず、`stop` に `bestmove` を返していて、ほかの起動が進んでいなければ、
    /// 起こし直さずにそのときの結果を返す。要求は受けたことにする（`latest_request` と `started_by`）。
    /// 覚えた局面は消す（起こし直したときと同じく、局面を送り直させる）
    async fn reuse_loaded(
        &self,
        engine_path: &str,
        input: &StartInput,
        request: Request,
    ) -> Option<StartOutcome> {
        let mut startup = self.startup.lock().await;
        if startup.is_superseded(request) || startup.cancel.is_some() || *self.unanswered.borrow() {
            return None;
        }
        let started_with = startup.started_with.as_ref()?;
        if started_with.engine_path != engine_path
            || format!("{:?}", started_with.input) != format!("{input:?}")
        {
            return None;
        }
        let id = startup.engine_id.clone()?;
        // **探索中のプロセスは使わない。** セッションを空けても探索は止まらないので、使うと次の開始が
        // 前の探索の終わりを待ったまま断られる
        let idle = match self.registry.get(&id).await {
            Some(process) => process.protocol().is_idle(),
            None => false,
        };
        if !idle {
            return None;
        }
        let outcome = started_with.outcome.clone();
        startup.latest_request = request;
        startup.started_by = request;
        startup.current_position = None;
        Some(outcome)
    }

    /// 新しい起動を始める（`take_over`）。返すのはその起動の世代と取り消しの欄
    async fn begin_start(&self, request: Request) -> Option<(u64, CancellationToken)> {
        let cancel = CancellationToken::new();
        let generation = self.take_over(request, Some(cancel.clone())).await?;
        Some((generation, cancel))
    }

    /// 要求を受け、いまのプロセスを手放す。**起こす起動と `shutdown` はどちらもここを通す**（使い回す起動は `reuse_loaded`）。
    ///
    /// 世代を上げ、進行中の起動を取り消して `next` に置き換え、覚えた局面を消し、
    /// `engine_id` から外したプロセスを待機させる（`park_or_drop`）。`request` が既に受けた要求より古ければ何もせず `None`
    async fn take_over(&self, request: Request, next: Option<CancellationToken>) -> Option<u64> {
        let (generation, previous) = {
            let mut startup = self.startup.lock().await;
            if startup.is_superseded(request) {
                return None;
            }
            startup.latest_request = request;
            startup.generation += 1;
            if let Some(previous) = std::mem::replace(&mut startup.cancel, next) {
                previous.cancel();
            }
            // **前のプロセスの局面を次へ持ち越さない。** ロックの外で消すと、前のプロセスを
            // 落とす間に追い越した起動が覚えた局面を消す
            startup.current_position = None;
            let started_with = startup.started_with.take();
            (
                startup.generation,
                startup.engine_id.take().map(|id| (id, started_with)),
            )
        };
        if let Some((id, started_with)) = previous {
            self.park_or_drop(&id, started_with).await;
        }
        Some(generation)
    }

    /// 外したプロセスを待機させる。**`stop` に `bestmove` を返していないか、起こした設定を覚えていなければ落とす**
    /// （待機させてよいのは探索しておらず閉じていないプロセスだけ。`EnginePool::park` が探索中のものを落とす）
    async fn park_or_drop(&self, id: &str, started_with: Option<StartedWith>) {
        let process = self.registry.get(id).await;
        match (started_with, process) {
            (Some(started_with), Some(process)) if !*self.unanswered.borrow() => {
                self.pool
                    .park(Parked {
                        process,
                        origin: started_with.origin,
                        role: Role::Analysis,
                        applied: started_with.applied,
                        after_game: false,
                    })
                    .await;
            }
            _ => self.drop_engine(id).await,
        }
    }

    /// 起動を終えたプロセスを `engine_id` に載せる。世代が古ければ落として `Cancelled`。
    ///
    /// **世代の確認と `engine_id` への書き込みを、ロックを離さずに行う。** 離すと、検査してから
    /// 書くまでの間に次の起動が前の `engine_id` を落とし終え、ここが古いプロセスを書き戻す
    async fn publish(
        &self,
        generation: u64,
        request: Request,
        process: Arc<EngineProcess>,
    ) -> Result<EngineInfo, EngineError> {
        let mut startup = self.startup.lock().await;
        if startup.generation != generation {
            drop(startup);
            self.registry.shutdown(&process.id).await;
            return Err(cancelled_start());
        }
        startup.cancel = None;
        startup.started_by = request;
        startup.engine_id = Some(process.id.clone());
        Ok(process.info.clone())
    }

    /// 検討用エンジンのプロトコル層。起動していなければ `NotInitialized`。
    async fn protocol(&self) -> Result<UsiProtocol, EngineError> {
        let id = self
            .startup
            .lock()
            .await
            .engine_id
            .clone()
            .ok_or_else(|| EngineError::NotInitialized("Engine not initialized".to_string()))?;

        // レジストリから消えている＝落とされた後。ID を持っているだけでは起動を意味しない
        let process = self.registry.get(&id).await.ok_or_else(|| {
            EngineError::NotInitialized("Engine is no longer running".to_string())
        })?;

        Ok(process.protocol())
    }

    /// 検討用のエンジンを落とす。起動中のものも止める。
    ///
    /// `request` が既に受けた要求より古ければ何もしない——後から撃たれた起動を落とさない。
    /// 世代を上げるので、後から終わった起動は `engine_id` へ書かない
    pub async fn shutdown(&self, request: Request) -> Result<(), EngineError> {
        if self.take_over(request, None).await.is_none() {
            log::debug!(target: LOGT, "shutdown: superseded by a newer request");
        }
        Ok(())
    }

    /// エンジンを落とす。`stop` に `bestmove` を返していないなら `quit` を待たない
    async fn drop_engine(&self, id: &str) {
        if self.unanswered.send_replace(false) {
            self.registry.kill(id).await;
        } else {
            self.registry.shutdown(id).await;
        }
    }

    /// `stop` に `bestmove` を返していないなら断る
    fn refuse_if_unanswered(&self) -> Result<(), EngineError> {
        if *self.unanswered.borrow() {
            return Err(EngineError::InvalidState(
                "the engine has not answered stop yet".to_string(),
            ));
        }
        Ok(())
    }

    /// `stop` に返る `bestmove` を待つ。**プロセスを落としても返る**（呼び出し側は番号で捨てられる）
    pub fn watch_answered(&self) -> impl std::future::Future<Output = ()> + Send + 'static {
        let mut unanswered = self.unanswered.subscribe();
        async move {
            let _ = unanswered.wait_for(|waiting| !*waiting).await;
        }
    }

    /// `request` が既に受けた要求より古いか（読むだけ。確定は `start_engine` / `shutdown` が
    /// 同じロックの下で決める）
    pub async fn is_superseded(&self, request: Request) -> bool {
        self.startup.lock().await.is_superseded(request)
    }

    /// 最後に起動を終えたプロセスを起動した要求の番号。まだ1度も起動していなければ 0。
    ///
    /// 落とした後も前の番号のまま残る。読み手（`coordinator` の停止）が知らせに載せるのは
    /// `stop` に `bestmove` が返らなかったときだけで、それは起動したプロセスがあるときに限る
    pub async fn started_by(&self) -> Request {
        self.startup.lock().await.started_by
    }

    /// 読む局面を覚える。**線には書かない。**
    ///
    /// `position` を書くのは `go` の直前だけ（`start_search`）。盤が動くたびに書くと、
    /// 探索中のエンジンへ `position` が届く（USI は認めない）。順序をここ1か所で持つので、
    /// 呼び出し側が `stop` を待つ必要は無い
    pub async fn set_position(&self, position: &str) -> Result<(), EngineError> {
        // USI プロトコルは行指向なので、position 文字列への改行注入を拒否する
        if contains_usi_breaking_char(position) {
            return Err(EngineError::CommunicationFailed(
                "position string contains forbidden control character"
                    .to_string()
                    .into(),
            ));
        }

        self.protocol().await?;
        self.startup.lock().await.current_position = Some(position.to_string());
        Ok(())
    }

    /// 覚えた局面で探索を始める（手順「探索」）。**`position` と `go` を送る経路は全部ここを通す。**
    /// `stop` に `bestmove` を返していないエンジンには何も送らない。返すのは探索と、それへの止めるリクエストを受ける側
    async fn start_search(
        &self,
        params: GoParams,
    ) -> Result<(Search, oneshot::Receiver<StopReply>), EngineError> {
        let protocol = self.protocol().await?;
        self.refuse_if_unanswered()?;
        // **局面が無いなら `go` も出さない。** エンジンの中の前の局面か初期局面を読んで、
        // 盤と違う候補手が黙って出る
        let position = self.startup.lock().await.current_position.clone();
        let position = position.ok_or_else(|| {
            EngineError::InvalidState("no position has been set for this engine".to_string())
        })?;
        let search = protocol.search(position, params).await?;
        let (stop_tx, stop_rx) = oneshot::channel();
        self.startup.lock().await.search_stop = Some(stop_tx);
        Ok((search, stop_rx))
    }

    /// 検討用エンジンが直近に出した行。待たない（`UsiProtocol::recent_output`）
    pub async fn recent_output(&self) -> Option<String> {
        self.protocol().await.ok()?.recent_output()
    }

    /// 無限の検討を始め、途中経過と終わりを流す列を返す
    async fn start_infinite_analysis(
        &self,
    ) -> Result<mpsc::UnboundedReceiver<AnalysisStreamItem>, EngineError> {
        log::debug!(target: LOGT, "analysis.infinite.start: requested");
        let (search, stop_rx) = self
            .start_search(GoParams {
                infinite: true,
                ..GoParams::default()
            })
            .await?;

        let (result_tx, result_rx) = mpsc::unbounded_channel();
        tokio::spawn(Self::run_infinite_search(
            search,
            stop_rx,
            result_tx,
            Arc::clone(&self.unanswered),
        ));
        log::info!(target: LOGT, "analysis.infinite.started");
        Ok(result_rx)
    }

    /// 覚えた局面で無限の検討を始め、その結果をセッションの列として返す。
    ///
    /// **セッションを先に登録する。** 後にすると、走らせている間だけ「走っていない」に見える。
    /// 始められなければセッションを閉じてから断る
    pub async fn start_session(&self) -> Result<SessionStream, StartRefusal> {
        let session_id = self.open_session().await.map_err(|message| {
            log::warn!(target: LOGT, "start_session: rejected: {message}");
            StartRefusal::new(StartRefusalReason::Refused, message)
        })?;
        match self.start_infinite_analysis().await {
            Ok(receiver) => Ok(SessionStream {
                session_id,
                receiver,
                active: Arc::clone(&self.active_session),
            }),
            Err(e) => {
                log::error!(target: LOGT, "start_session: could not start: {e:?}");
                self.close_session(&session_id).await;
                // 線に届かなかった回は、エンジンは何も返していない
                let reason = match e {
                    EngineError::CommunicationFailed(_) | EngineError::Timeout(_) => {
                        StartRefusalReason::Unreachable
                    }
                    _ => StartRefusalReason::Refused,
                };
                Err(StartRefusal::new(
                    reason,
                    format!("Failed to start infinite analysis: {e}"),
                ))
            }
        }
    }

    /// 検討のセッションを1本登録し、その `session_id` を返す。
    ///
    /// **同時に走らせるのは1本まで。** 既に走っていれば断る。
    ///
    /// 検査と登録を同じロック区間でやる。分けると、2本の `invoke` が
    /// 両方とも「走っていない」を見てから両方とも登録する区間ができ、
    /// **探索中のエンジンへ2本目の `go` が出る**
    /// （USI は探索中の `position` / `go` を認めない）。
    /// 対局側が `Activity` と `Handover` で守っているのと同じ不変条件。
    ///
    /// 検討を始める経路は全部ここを通ること。通らない経路があると、
    /// その検討が走っている間ずっと「走っていない」に見える。
    pub async fn open_session(&self) -> Result<String, String> {
        let mut active = self.active_session.write().await;
        if active.is_some() {
            return Err("Analysis already running".to_string());
        }

        let session_id = new_session_id();
        *active = Some(session_id.clone());
        Ok(session_id)
    }

    /// 名指しのセッションを閉じる。別のセッションが走っていれば触らない。
    ///
    /// 開いた後に始められなかった経路も必ず通ること。通らないとセッションが残り、以後の検討が全部「既に走っている」で断られる
    pub async fn close_session(&self, session_id: &str) -> SessionEnd {
        let mut active = self.active_session.write().await;
        match active.as_deref() {
            Some(running) if running == session_id => {
                *active = None;
                SessionEnd::Ended
            }
            None => SessionEnd::AlreadyGone,
            Some(_) => SessionEnd::NotRunning,
        }
    }

    /// 走っているセッションを閉じ、閉じたものを返す。無ければ `None`
    pub async fn close_running_session(&self) -> Option<String> {
        self.active_session.write().await.take()
    }

    /// 走っているセッション（テストが出入りを見る）
    #[cfg(test)]
    pub async fn active_session(&self) -> Option<String> {
        self.active_session.read().await.clone()
    }

    /// セッションの欄そのもの（知らせを流すときにロックを握っていないことをテストが見る）
    #[cfg(test)]
    pub fn session_lock(&self) -> Arc<RwLock<Option<String>>> {
        Arc::clone(&self.active_session)
    }

    /// 検討を止める。
    ///
    /// **エンジンが既に居なくても、届かなくても成功にする。** 要求は「止まっていること」で、
    /// 落ちているならその要求は満たせている。届かない理由（書けない、終わった）は終わりの見張り
    /// （`coordinator` の `watch_engine_end`）が別に知らせる。`Err` を返すと、後片付けの途中に
    /// 置かれた呼び出し（`stop_all_sessions`）が `?` で折れて、その先のレジストリの掃除まで走らなくなる。
    ///
    /// 止めるのは探索を回す側（`run_infinite_search`）で、
    /// ここは頼んで答えを待つだけ。**答えは `bestmove` を待ってから返る**（`stop_within_grace`）。
    /// `stop` を書けただけでは探索は終わっておらず、ここで返すと、呼び出し側は次の `go` をその前に出す。
    /// 上限までに `bestmove` が来なければ `Unanswered`
    pub async fn stop_search(&self) -> Result<StopOutcome, EngineError> {
        if let Err(e) = self.protocol().await {
            log::debug!(target: LOGT, "stop_search: nothing to stop ({e})");
            return Ok(StopOutcome::Stopped);
        }

        // 既に待ち切った探索へ撃ち直しても、同じ上限を待つだけ
        if *self.unanswered.borrow() {
            return Ok(StopOutcome::Unanswered);
        }

        let Some(stop) = self.startup.lock().await.search_stop.take() else {
            return Ok(StopOutcome::Stopped);
        };
        let (reply, answer) = oneshot::channel();
        if stop.send(reply).is_err() {
            log::debug!(target: LOGT, "stop_search: the search had already ended");
            return Ok(StopOutcome::Stopped);
        }
        // 答えずに抜けたなら、探索はもう持たれていない
        Ok(answer.await.unwrap_or(StopOutcome::Stopped))
    }

    /// 無限の検討の探索を1本持ち、届いた行を結果の列へ読み替える。止めるリクエストが来たら止めて答える
    async fn run_infinite_search(
        mut search: Search,
        mut stop_requested: oneshot::Receiver<StopReply>,
        result_tx: mpsc::UnboundedSender<AnalysisStreamItem>,
        unanswered: Arc<watch::Sender<bool>>,
    ) {
        log::debug!(target: LOGT, "stream: start");

        let mut current_result = AnalysisResult::default();
        let mut processed: u64 = 0;
        let mut pacer = UpdatePacer::new(UPDATE_INTERVAL);

        loop {
            let line = tokio::select! {
                biased;
                // 送り手が捨てられた（次の探索が置き換えたか、検討の持ち主が消えた）回も止める。
                // 答える先が無いだけ
                request = &mut stop_requested => {
                    let stopped = Self::stop_within_grace(search, &unanswered).await;
                    answer_stop_request(request.ok(), &stopped);
                    break;
                }
                () = pacer.held_due() => {
                    pacer.flushed();
                    if result_tx
                        .send(AnalysisStreamItem::Update(current_result.clone()))
                        .is_err()
                    {
                        log::debug!(target: LOGT, "stream: result channel closed");
                        break;
                    }
                    continue;
                }
                line = search.next_line() => line,
            };
            processed += 1;

            match line {
                Ok(Some(SearchLine::Info(info_params))) => {
                    if apply_info_params(&info_params, &mut current_result)
                        && pacer.offer()
                        && result_tx
                            .send(AnalysisStreamItem::Update(current_result.clone()))
                            .is_err()
                    {
                        log::debug!(target: LOGT, "stream: result channel closed");
                        break;
                    }
                }
                Ok(Some(SearchLine::Checkmate(checkmate_params))) => {
                    Self::process_checkmate(&checkmate_params, &mut current_result);
                    log::info!(target: LOGT, "stream: checkmate received");
                    pacer.flushed();
                    let _ = result_tx.send(AnalysisStreamItem::Update(current_result.clone()));
                }
                Ok(Some(SearchLine::BestMove(_))) => {
                    let _ = result_tx.send(AnalysisStreamItem::Finished(current_result.clone()));
                    break;
                }
                // 出力が終わった。知らせるのは終わりの見張り（`coordinator` の `watch_engine_end`）
                Ok(None) | Err(_) => break,
            }
        }
        log::debug!(target: LOGT, "stream: end processed={}", processed);
    }

    /// 探索を止める（`Search::stop`）。上限まで `bestmove` が返らなければ `unanswered` を立て、
    /// 遅れた `bestmove` を待って下ろすタスクを起こす。
    ///
    /// **立ててから返す。** 返してから立てると、呼び出し側が次の `go` を通す区間ができる。
    /// 遅れた `bestmove` が来るまで状態機械が `State::Stopping`（Q4）に残り、このプロセスで次の探索を断る。
    /// 届かない回はその理由で断る
    async fn stop_within_grace(
        search: Search,
        unanswered: &Arc<watch::Sender<bool>>,
    ) -> Result<StopOutcome, EngineError> {
        match search.stop(ANALYSIS_STOP_GRACE).await {
            StopAnswer::Answered(_) => Ok(StopOutcome::Stopped),
            StopAnswer::Unreachable(e) => Err(e),
            StopAnswer::Unanswered(late) => {
                unanswered.send_replace(true);
                log::warn!(
                    target: LOGT,
                    "stop: no bestmove within {ANALYSIS_STOP_GRACE:?}; refusing the next position and go"
                );
                tokio::spawn(wait_for_late_answer(late, Arc::clone(unanswered)));
                Ok(StopOutcome::Unanswered)
            }
        }
    }

    /// 検討の探索に来た `checkmate`（通常の `go` で詰みを返すエンジンがある）。手順だけを結果に載せ、
    /// 詰まない・時間切れ・非対応・読めないは空の手順にする（言い分けるのは詰み探索 `mate_search`）
    fn process_checkmate(answer: &MateAnswer, result: &mut AnalysisResult) {
        result.mate_sequence = Some(match answer {
            MateAnswer::Answer(Checkmate::Mate(moves)) => moves.clone(),
            MateAnswer::Answer(
                Checkmate::NoMate | Checkmate::Timeout | Checkmate::NotImplemented,
            )
            | MateAnswer::Unreadable(_) => Vec::new(),
        });
    }
}

/// 要求が、既に受けたより新しい要求に追い越されていた（`Request`）
pub(super) fn superseded_request() -> EngineError {
    EngineError::Cancelled("a newer request was already received".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 消えたセッションの途中経過は流さない。列が終わったら、自分のセッションだけを閉じる
    #[tokio::test]
    async fn a_session_stream_passes_on_only_its_own_session() {
        let (tx, receiver) = mpsc::unbounded_channel();
        let active = Arc::new(RwLock::new(Some("other".to_string())));
        let mut stream = SessionStream {
            session_id: "mine".to_string(),
            receiver,
            active: Arc::clone(&active),
        };
        tx.send(AnalysisStreamItem::Update(AnalysisResult::default()))
            .expect("送れる");
        tx.send(AnalysisStreamItem::Finished(AnalysisResult::default()))
            .expect("送れる");
        drop(tx);

        assert!(stream.next().await.is_none(), "別のセッションの間に流した");
        assert_eq!(
            active.read().await.as_deref(),
            Some("other"),
            "別のセッションを閉じた"
        );
    }

    /// 自分のセッションなら流し、エンジンが探索を終えたらセッションを閉じてから知らせる
    #[tokio::test]
    async fn a_session_stream_closes_its_session_before_the_completion() {
        let (tx, receiver) = mpsc::unbounded_channel();
        let active = Arc::new(RwLock::new(Some("mine".to_string())));
        let mut stream = SessionStream {
            session_id: "mine".to_string(),
            receiver,
            active: Arc::clone(&active),
        };
        tx.send(AnalysisStreamItem::Update(AnalysisResult::default()))
            .expect("送れる");
        tx.send(AnalysisStreamItem::Finished(AnalysisResult::default()))
            .expect("送れる");

        assert!(matches!(stream.next().await, Some(SessionItem::Update(_))));
        assert!(matches!(
            stream.next().await,
            Some(SessionItem::Complete(_))
        ));
        assert!(
            active.read().await.is_none(),
            "知らせた時点でセッションが残っている"
        );
    }

    /// 起動（`start_engine`）を実プロセスでテストする
    #[cfg(unix)]
    mod starting {
        use super::*;
        use crate::engine::protocol::USI_OK_TIMEOUT;
        use crate::engine::registry::script::place_script as place;
        use std::path::Path;

        /// `usi` に `usiok` を返し、`isready` に `readyok` を返さない台本
        const NEVER_READY: &str = r#"while read line; do
  case "$line" in
    usi) printf 'id name Silent\nusiok\n' ;;
  esac
done"#;

        /// `usi` と `isready` に `usiok` と `readyok` を返す台本
        const READY: &str = r#"while read line; do
  case "$line" in
    usi) printf 'id name Ready\nusiok\n' ;;
    isready) echo readyok ;;
  esac
done"#;

        fn engine(path: &Path) -> &str {
            path.to_str().expect("パス")
        }

        /// 設定を送り `readyok` まで通したら、エンジンの情報を返し `engine_id` に載せる
        #[tokio::test]
        async fn a_start_returns_the_info_and_keeps_the_engine() {
            let dir = test_support::dir::temp_dir("analyzer-start-ok");
            let path = place(&dir, "ready.sh", READY).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            );

            let info = analyzer
                .start_engine(engine(&path), &StartInput::default(), 1)
                .await
                .expect("起動できる");
            assert_eq!(info.info.name, "Ready");
            assert!(
                analyzer.protocol().await.is_ok(),
                "`engine_id` に載っていない"
            );

            analyzer.shutdown(8).await.expect("外せる");
            assert!(
                analyzer.protocol().await.is_err(),
                "`engine_id` に残っている"
            );
            assert_eq!(registry.ids().await.len(), 1, "待機させずに落とした");
            registry.shutdown_all().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 同じ設定で生きているプロセスがあれば、起こし直さずに使う。評価関数が違えば別のプロセスを起こし、前のものは待機させる。
        /// 画面を読み直す（ワークスペースの切り替え）と、同じ設定の起動がもう一度来る
        #[tokio::test]
        async fn the_engine_is_kept_for_the_same_settings_and_parked_for_others() {
            let dir = test_support::dir::temp_dir("analyzer-start-reuse_loaded");
            let path = place(&dir, "ready.sh", READY).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            );

            analyzer
                .start_engine(engine(&path), &StartInput::default(), 1)
                .await
                .expect("起動できる");
            let first = registry.ids().await;

            let again = analyzer
                .start_engine(engine(&path), &StartInput::default(), 2)
                .await
                .expect("同じ設定でもう一度起動できる");
            assert_eq!(again.info.name, "Ready");
            assert_eq!(
                registry.ids().await,
                first,
                "同じ設定なのに起こし直している"
            );
            assert_eq!(analyzer.started_by().await, 2);

            let other = StartInput {
                eval_path: Some(dir.to_string_lossy().into_owned()),
                ..StartInput::default()
            };
            analyzer
                .start_engine(engine(&path), &other, 3)
                .await
                .expect("別の設定で起動できる");
            let both = registry.ids().await;
            assert_eq!(both.len(), 2, "前のプロセスを待機させていない");
            assert!(both.contains(&first[0]));

            // 戻すと、待機させた前のプロセスを借りる
            analyzer
                .start_engine(engine(&path), &StartInput::default(), 4)
                .await
                .expect("元の設定で起動できる");
            assert_eq!(
                registry.ids().await.len(),
                2,
                "待機させたプロセスを借りずに起こした"
            );

            registry.shutdown_all().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 申告にある軽い値だけを変えると、同じプロセスへ値を送り直す（起こし直さない）
        #[tokio::test]
        async fn a_light_value_change_is_sent_to_the_same_engine() {
            let dir = test_support::dir::temp_dir("analyzer-start-light");
            let path = place(
                &dir,
                "threads.sh",
                r#"while read line; do
  echo "$line" >> seen.log
  case "$line" in
    usi) printf 'id name Ready\noption name Threads type spin default 1 min 1 max 64\nusiok\n' ;;
    isready) echo readyok ;;
  esac
done"#,
            )
            .await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            );
            let threads = |value: &str| StartInput {
                values: vec![SetOptionValue {
                    name: "Threads".to_string(),
                    value: value.to_string(),
                }],
                ..StartInput::default()
            };

            analyzer
                .start_engine(engine(&path), &threads("1"), 1)
                .await
                .expect("起動できる");
            let first = registry.ids().await;
            analyzer
                .start_engine(engine(&path), &threads("3"), 2)
                .await
                .expect("値を変えて起動できる");

            assert_eq!(registry.ids().await, first, "再起動した");
            let seen = std::fs::read_to_string(dir.join("seen.log")).expect("受けた行");
            assert_eq!(seen.lines().filter(|l| *l == "usi").count(), 1, "{seen}");
            assert!(seen.contains("setoption name Threads value 3"), "{seen}");
            assert!(
                analyzer.protocol().await.is_ok(),
                "`engine_id` に載っていない"
            );

            registry.shutdown_all().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 探索中のプロセスは、同じ設定でも使わずに起こし直す。セッションを空けても探索は止まらないので、
        /// 使うと次の検討の開始が前の探索の終わりを待ったまま断られる
        #[tokio::test]
        async fn a_searching_engine_is_replaced_even_for_the_same_settings() {
            let dir = test_support::dir::temp_dir("analyzer-start-reuse_loaded-searching");
            let path = place(&dir, "ready.sh", READY).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            );

            analyzer
                .start_engine(engine(&path), &StartInput::default(), 1)
                .await
                .expect("起動できる");
            let first = registry.ids().await;
            analyzer
                .set_position(crate::engine::protocol::machine::HIRATE)
                .await
                .expect("局面を覚える");
            let _stream = analyzer
                .start_infinite_analysis()
                .await
                .expect("検討を始められる");

            analyzer
                .start_engine(engine(&path), &StartInput::default(), 2)
                .await
                .expect("同じ設定でもう一度起動できる");
            assert_ne!(
                registry.ids().await,
                first,
                "探索中のプロセスを使い回している"
            );

            analyzer
                .set_position(crate::engine::protocol::machine::HIRATE)
                .await
                .expect("局面を覚える");
            match tokio::time::timeout(Duration::from_secs(2), analyzer.start_infinite_analysis())
                .await
            {
                Ok(Ok(_)) => {}
                Ok(Err(e)) => panic!("次の検討を始められない: {e}"),
                Err(_) => panic!("次の検討の開始が前の探索の終わりを待っている"),
            }

            analyzer.shutdown(3).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// `readyok` を待っている間に止めたら、取り消しで返り、起動中のプロセスも残さない
        #[tokio::test]
        async fn stopping_while_loading_cancels_and_leaves_nothing() {
            let dir = test_support::dir::temp_dir("analyzer-start-stop");
            let path = place(&dir, "silent.sh", NEVER_READY).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = Arc::new(EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            ));

            let starting = {
                let analyzer = Arc::clone(&analyzer);
                let path = path.clone();
                tokio::spawn(async move {
                    analyzer
                        .start_engine(engine(&path), &StartInput::default(), 2)
                        .await
                })
            };
            // 握手を終えて `readyok` を待つところまで進める
            wait_until(|| async { !registry.ids().await.is_empty() }).await;
            analyzer.shutdown(9).await.expect("止められる");

            let result = tokio::time::timeout(Duration::from_secs(10), starting)
                .await
                .expect("止めても起動の待ちが解けない")
                .expect("タスク");
            assert!(
                matches!(result, Err(EngineError::Cancelled(_))),
                "取り消しとして返っていない: {result:?}"
            );
            assert!(
                registry.ids().await.is_empty(),
                "起動中のプロセスが残っている"
            );
            assert!(
                analyzer.protocol().await.is_err(),
                "止めたのに `engine_id` に載っている"
            );
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 起動中に次の起動が来たら、前の起動は取り消され、残るのは後の1本だけ
        #[tokio::test]
        async fn a_newer_start_replaces_the_one_still_loading() {
            let dir = test_support::dir::temp_dir("analyzer-start-replace");
            let silent = place(&dir, "silent.sh", NEVER_READY).await;
            let ready = place(&dir, "ready.sh", READY).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = Arc::new(EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            ));

            let first = {
                let analyzer = Arc::clone(&analyzer);
                tokio::spawn(async move {
                    analyzer
                        .start_engine(engine(&silent), &StartInput::default(), 3)
                        .await
                })
            };
            wait_until(|| async { !registry.ids().await.is_empty() }).await;

            let info = analyzer
                .start_engine(engine(&ready), &StartInput::default(), 4)
                .await
                .expect("後の起動は通る");
            assert_eq!(info.info.name, "Ready");

            let first = tokio::time::timeout(Duration::from_secs(10), first)
                .await
                .expect("前の起動の待ちが解けない")
                .expect("タスク");
            assert!(
                matches!(first, Err(EngineError::Cancelled(_))),
                "前の起動が取り消されていない: {first:?}"
            );
            let ids = registry.ids().await;
            assert_eq!(ids.len(), 1, "残っているプロセスが1本でない: {ids:?}");
            assert_eq!(analyzer.held_id().await.as_ref(), ids.first());

            analyzer.shutdown(10).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// `usi` を受けたら目印のファイルを置き、何も返さない台本
        const NEVER_USIOK: &str = r#"while read line; do
  case "$line" in
    usi) touch saw-usi ;;
  esac
done"#;

        /// `usiok` を待っている間に止めたら、待ちの上限（`USI_OK_TIMEOUT`）を待たずに
        /// 取り消しで返り、起動中のプロセスも残さない
        #[tokio::test]
        async fn stopping_before_usiok_cancels_without_waiting_for_the_limit() {
            let dir = test_support::dir::temp_dir("analyzer-start-before-usiok");
            let path = place(&dir, "mute.sh", NEVER_USIOK).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = Arc::new(EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            ));

            let starting = {
                let analyzer = Arc::clone(&analyzer);
                let path = path.clone();
                tokio::spawn(async move {
                    analyzer
                        .start_engine(engine(&path), &StartInput::default(), 5)
                        .await
                })
            };
            let saw_usi = dir.join("saw-usi");
            wait_until(|| {
                let saw_usi = saw_usi.clone();
                async move { saw_usi.exists() }
            })
            .await;
            analyzer.shutdown(11).await.expect("止められる");

            assert!(
                Duration::from_secs(10) < USI_OK_TIMEOUT,
                "待ちの上限より先に諦めていない"
            );
            let result = tokio::time::timeout(Duration::from_secs(10), starting)
                .await
                .expect("止めても `usiok` の待ちが解けない")
                .expect("タスク");
            assert!(
                matches!(result, Err(EngineError::Cancelled(_))),
                "取り消しとして返っていない: {result:?}"
            );
            assert!(
                registry.ids().await.is_empty(),
                "起動中のプロセスがレジストリに載っている"
            );
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 送れない値の起動も、前の起動を取り消してから断る。利用者は既に別の設定へ移っており、
        /// 断るだけだと前の起動が `engine_id` に載って、フロントの失敗と並んで動き続ける
        #[tokio::test]
        async fn an_unsendable_option_still_replaces_the_start_in_flight() {
            let dir = test_support::dir::temp_dir("analyzer-start-invalid");
            let path = place(&dir, "silent.sh", NEVER_READY).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = Arc::new(EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            ));

            let first = {
                let analyzer = Arc::clone(&analyzer);
                let path = path.clone();
                tokio::spawn(async move {
                    analyzer
                        .start_engine(engine(&path), &StartInput::default(), 1)
                        .await
                })
            };
            wait_until(|| async { !registry.ids().await.is_empty() }).await;

            let broken = SetOptionValue {
                name: "EvalDir".to_string(),
                value: "/eval\nquit".to_string(),
            };
            let error = analyzer
                .start_engine(
                    engine(&path),
                    &StartInput {
                        values: vec![broken],
                        ..StartInput::default()
                    },
                    2,
                )
                .await
                .expect_err("改行を含む値を通している");
            assert!(matches!(error, EngineError::InvalidState(_)), "{error}");

            let first = tokio::time::timeout(Duration::from_secs(10), first)
                .await
                .expect("前の起動の待ちが解けない")
                .expect("タスク");
            assert!(
                matches!(first, Err(EngineError::Cancelled(_))),
                "前の起動が取り消されていない: {first:?}"
            );
            assert!(registry.ids().await.is_empty(), "前の起動が残っている");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 既に受けた要求より古い起動は、何もせずに断る（`Request`）。Rust に着く順が
        /// 撃った順と逆になっても、フロントが捨てた古い起動が動いているエンジンを落とさない
        #[tokio::test]
        async fn an_older_start_request_does_not_replace_a_newer_one() {
            let dir = test_support::dir::temp_dir("analyzer-start-stale");
            let path = place(&dir, "ready.sh", READY).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            );

            analyzer
                .start_engine(engine(&path), &StartInput::default(), 5)
                .await
                .expect("起動できる");
            let before = registry.ids().await;

            let stale = analyzer
                .start_engine(engine(&path), &StartInput::default(), 3)
                .await;
            assert!(
                matches!(stale, Err(EngineError::Cancelled(_))),
                "古い要求が通っている: {stale:?}"
            );
            assert_eq!(
                registry.ids().await,
                before,
                "古い要求が動いているエンジンを入れ替えた"
            );

            // 古い停止も効かない
            analyzer.shutdown(4).await.expect("断るだけ");
            assert_eq!(
                registry.ids().await,
                before,
                "古い停止が動いているエンジンを落とした"
            );
            assert!(
                analyzer.protocol().await.is_ok(),
                "`engine_id` から外れている"
            );

            analyzer.shutdown(6).await.expect("外せる");
            assert!(
                analyzer.protocol().await.is_err(),
                "`engine_id` に残っている"
            );
            registry.shutdown_all().await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 載せたプロセスを起動した要求の番号を返す（`started_by`）。世代でも、最後に受けた要求でもない
        #[tokio::test]
        async fn started_by_names_the_request_that_started_the_running_engine() {
            let dir = test_support::dir::temp_dir("analyzer-started-by");
            let path = place(&dir, "ready.sh", READY).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            );

            for request in [5, 9] {
                analyzer
                    .start_engine(engine(&path), &StartInput::default(), request)
                    .await
                    .expect("起動できる");
                assert_eq!(analyzer.started_by().await, request);
            }

            let stale = analyzer
                .start_engine(engine(&path), &StartInput::default(), 7)
                .await;
            assert!(matches!(stale, Err(EngineError::Cancelled(_))), "{stale:?}");
            assert_eq!(
                analyzer.started_by().await,
                9,
                "断った要求の番号を名乗っている"
            );

            analyzer.shutdown(10).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// `EvalFile` を申告し、受けた行と cwd を書き残す台本（zermelo の形）
        const LOGS_WHAT_IT_GETS: &str = r#"pwd > cwd.txt
while read line; do
  echo "$line" >> got.txt
  case "$line" in
    usi) printf 'id name Logged\noption name EvalFile type string default \noption name USI_Ponder type check default false\nusiok\n' ;;
    isready) echo readyok ;;
  esac
done"#;

        /// 評価関数は**申告した名前で**届き（`EvalFile` を申告するエンジンに `EvalDir` を送らない）、
        /// cwd は実行ファイルのフォルダ
        #[tokio::test]
        async fn the_eval_goes_by_the_declared_name_and_cwd_is_the_engine_folder() {
            let dir = test_support::dir::temp_dir("analyzer-start-binding");
            let path = place(&dir, "logged.sh", LOGS_WHAT_IT_GETS).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            );

            let input = StartInput {
                values: vec![SetOptionValue {
                    name: "Unknown".to_string(),
                    value: "1".to_string(),
                }],
                eval_path: Some("/ai/zermelo/eval/model.bin".to_string()),
                book: None,
            };
            let outcome = analyzer
                .start_engine(engine(&path), &input, 1)
                .await
                .expect("起動できる");

            let got = std::fs::read_to_string(dir.join("got.txt")).expect("受けた行");
            assert!(
                got.contains("setoption name EvalFile value /ai/zermelo/eval/model.bin"),
                "{got}"
            );
            assert!(
                !got.contains("EvalDir"),
                "申告に無い名前を送っている: {got}"
            );
            assert!(
                !got.contains("Unknown"),
                "申告に無い利用者の値を送っている: {got}"
            );
            assert!(outcome.warnings.contains(&StartWarning::NotDeclared {
                name: "Unknown".to_string()
            }));
            let cwd = std::fs::read_to_string(dir.join("cwd.txt")).expect("cwd");
            assert_eq!(
                std::fs::canonicalize(cwd.trim()).expect("cwd"),
                std::fs::canonicalize(&dir).expect("dir"),
                "cwd が実行ファイルのフォルダでない"
            );

            analyzer.shutdown(2).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// `BookDir` と選択肢の `BookFile` を申告し、受けた行を書き残す台本。`mode` で定跡まわりの返し方を変える:
        /// `reject`（V9.00: 選択肢に無い `BookFile` に `combo value not found`）、`read`（V8.30: 黙って受け、
        /// `isready` で `read book file : <パス>`）、`cantread`（受けて `can't read file : <パス>`）、
        /// `silent`（受けて何も言わない）、`noanswer`（2回目の `usi` に `usiok` を返さない）、`exit`（検査で落ちる）
        fn book_engine(mode: &str) -> String {
            format!(
                r#"MODE={mode}
N=0
V=
while read line; do
  echo "$line" >> got.txt
  case "$line" in
    usi)
      N=$((N+1))
      if [ "$N" -gt 1 ] && [ "$MODE" = noanswer ]; then continue; fi
      printf 'id name Book\noption name BookDir type string default book\noption name BookFile type combo default standard_book.db var no_book var standard_book.db var user_book1.db\noption name USI_OwnBook type check default true\nusiok\n' ;;
    "setoption name BookFile value no_book"|"setoption name BookFile value standard_book.db"|"setoption name BookFile value user_book1.db") V= ;;
    "setoption name BookFile value "*)
      V="${{line#setoption name BookFile value }}"
      case "$MODE" in
        reject) echo "info string Error! : combo value not found, value = x" ;;
        exit) echo boom >&2; exit 1 ;;
      esac ;;
    isready)
      if [ -n "$V" ]; then
        case "$MODE" in
          read) echo "info string read book file : $V" ;;
          cantread) echo "info string Error! : can't read file : $V" ;;
        esac
      fi
      echo readyok ;;
  esac
done"#
            )
        }

        fn mybook() -> StartInput {
            StartInput {
                book: Some(BookChoice {
                    path: "/ai/li/book/mybook.db".to_string(),
                    use_in_analysis: true,
                }),
                ..StartInput::default()
            }
        }

        /// 選択肢に無い名前の定跡は、**その回のプロセスに**パスを受けるかを検査してから送り、送ったら
        /// 読めたかを `readyok` までの出力で検査する。どの返し方でも黙って別の定跡で動かさない
        #[tokio::test]
        async fn a_book_outside_the_vars_is_sent_as_a_path_only_when_it_is_accepted_and_read() {
            let file = || "mybook.db".to_string();
            for (mode, sent_path, warning) in [
                (
                    "reject",
                    false,
                    Some(StartWarning::BookNameNotInVars { file: file() }),
                ),
                ("read", true, None),
                (
                    "cantread",
                    true,
                    Some(StartWarning::BookNotLoaded { file: file() }),
                ),
                (
                    "silent",
                    true,
                    Some(StartWarning::BookLoadUnconfirmed { file: file() }),
                ),
            ] {
                let dir = test_support::dir::temp_dir("analyzer-start-book-path");
                let path = place(&dir, "book.sh", &book_engine(mode)).await;
                let registry = Arc::new(EngineRegistry::new());
                let analyzer = EngineAnalyzer::new(
                    Arc::clone(&registry),
                    Arc::new(EnginePool::new(Arc::clone(&registry))),
                );

                let outcome = analyzer
                    .start_engine(engine(&path), &mybook(), 1)
                    .await
                    .expect("起動できる");

                let got = std::fs::read_to_string(dir.join("got.txt")).expect("受けた行");
                assert_eq!(
                    got.contains("setoption name BookFile value /ai/li/book/mybook.db"),
                    sent_path,
                    "{mode}: {got}"
                );
                let book_warnings: Vec<&StartWarning> = outcome
                    .warnings
                    .iter()
                    .filter(|w| {
                        matches!(
                            w,
                            StartWarning::BookNameNotInVars { .. }
                                | StartWarning::BookNotLoaded { .. }
                                | StartWarning::BookLoadUnconfirmed { .. }
                                | StartWarning::BookPathCheckTimedOut { .. }
                        )
                    })
                    .collect();
                assert_eq!(book_warnings, warning.iter().collect::<Vec<_>>(), "{mode}");

                analyzer.shutdown(2).await.expect("落とせる");
                let _ = std::fs::remove_dir_all(&dir);
            }
        }

        /// 2回目の `usi` に `usiok` を返さないエンジンは、上限で `NoAnswer` として定跡を切り、名前の問題とは別の
        /// 警告で知らせる（`BOOK_PATH_CHECK_LIMIT` ぶん待つ）
        #[tokio::test]
        async fn no_answer_to_the_path_check_switches_the_book_off_with_its_own_warning() {
            let dir = test_support::dir::temp_dir("analyzer-start-book-noanswer");
            let path = place(&dir, "book.sh", &book_engine("noanswer")).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            );

            let outcome = analyzer
                .start_engine(engine(&path), &mybook(), 1)
                .await
                .expect("起動できる");

            assert!(
                outcome
                    .warnings
                    .contains(&StartWarning::BookPathCheckTimedOut {
                        file: "mybook.db".to_string()
                    }),
                "{:?}",
                outcome.warnings
            );
            analyzer.shutdown(2).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 検査の途中で落ちたら、起動の他の段階と同じく直近の出力（stderr）を添えて断る
        #[tokio::test]
        async fn an_engine_that_dies_during_the_path_check_fails_with_its_output() {
            let dir = test_support::dir::temp_dir("analyzer-start-book-exit");
            let path = place(&dir, "book.sh", &book_engine("exit")).await;
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            );

            let failed = analyzer.start_engine(engine(&path), &mybook(), 1).await;
            let message = format!("{:?}", failed.expect_err("落ちる"));
            assert!(message.contains("boom"), "{message}");
            assert!(registry.ids().await.is_empty(), "プロセスが残っている");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 評価関数・定跡のパスも、改行を含めば**起こす前に**断る（`setoption` の値として送るので）
        #[tokio::test]
        async fn a_path_with_a_newline_is_refused_before_starting() {
            let dir = test_support::dir::temp_dir("analyzer-start-bad-path");
            // 起きたら目印のファイルを置く台本（起こしてから断ると、落としても目印のファイルが残る）
            let path = place(&dir, "marked.sh", &format!("touch started\n{READY}")).await;
            let _ = std::fs::remove_file(dir.join("started"));
            let registry = Arc::new(EngineRegistry::new());
            let analyzer = EngineAnalyzer::new(
                Arc::clone(&registry),
                Arc::new(EnginePool::new(Arc::clone(&registry))),
            );

            for input in [
                StartInput {
                    eval_path: Some("/ai/e\nquit/nn.bin".to_string()),
                    ..StartInput::default()
                },
                StartInput {
                    book: Some(BookChoice {
                        path: "/ai/b\nquit.db".to_string(),
                        use_in_analysis: true,
                    }),
                    ..StartInput::default()
                },
            ] {
                let error = analyzer
                    .start_engine(engine(&path), &input, 1)
                    .await
                    .expect_err("改行を含むパスを通している");
                assert!(matches!(error, EngineError::InvalidState(_)), "{error}");
                assert!(
                    registry.ids().await.is_empty(),
                    "断る前にエンジンを起こしている"
                );
                assert!(
                    !dir.join("started").exists(),
                    "断る前にエンジンを起こしている"
                );
            }
            let _ = std::fs::remove_dir_all(&dir);
        }

        async fn wait_until<F, Fut>(condition: F)
        where
            F: Fn() -> Fut,
            Fut: std::future::Future<Output = bool>,
        {
            for _ in 0..500 {
                if condition().await {
                    return;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            panic!("上限内に条件が満たされない");
        }
    }
}
