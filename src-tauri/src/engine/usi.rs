//! 1つのエンジンのプロセスとの USI の通信。状態機械（`oxshogi_usi::UsiMachine`）を保持するアクター、書き込みの
//! 順序、書き込みの停滞の検出、応答の対応付け、状態機械のエラーの変換を隠蔽する。

use std::collections::HashMap;
use std::time::{Duration, Instant};

use oxshogi_usi::{
    Asked, Effect, EngineCommand, EngineEnd, GameResult, GoParams, GuiCommand,
    InvalidUsiMessageError, SearchId, SearchLine, SetOption, StopReply, Ticket, UsiMachine,
    UsiMachineError, UsiPosition,
};
use tokio::io::AsyncWriteExt;
use tokio::sync::{mpsc, oneshot, watch};

use super::error::{remaining, EngineError, StartupReason, TIMED_OUT};
use super::logging::{cmd_summary, shown, with_cause, LogThrottle, MAX_SUMMARY_LEN};
use super::options::breaks_usi_line;
use super::process::{Diagnostics, Ending, Killer, Line, OutputLines, Pipes, Process, Stdin};
use super::wire::{EngineInfo, SetOptionValue};

const LOGT: &str = "obs_shogi::engine::usi";

/// 1行の書き込みの上限の時間。超えた場合も、書き込みは後で完了する可能性がある。超えた後の書き込みは全部
/// 拒否する
pub const WRITE_TIMEOUT: Duration = Duration::from_secs(2);

/// `usi` を送ってから `usiok` を待つ時間の上限
pub const USI_OK_TIMEOUT: Duration = Duration::from_secs(30);

/// `isready` を送ってから `readyok` を待つ時間の上限。評価関数の読み込みの時間を含む
pub const READY_TIMEOUT: Duration = Duration::from_secs(120);

/// `Usi::search` が、前の探索の `bestmove` を待つ時間の上限
pub const PREVIOUS_SEARCH_LIMIT: Duration = Duration::from_secs(10);

const SKIPPED_LINE_LOG_INTERVAL: Duration = Duration::from_secs(10);

/// 1つのプロセスとの通信。複製できない。ドロップすると、プロセスを強制終了する
#[derive(Debug)]
pub struct Usi {
    actor: mpsc::UnboundedSender<Input>,
    status: watch::Receiver<Status>,
    written: watch::Receiver<Written>,
    killer: Killer,
    diagnostics: Diagnostics,
}

/// アクターが1つずつ実行する処理
type Input = Box<dyn FnOnce(&mut Actor) + Send>;

struct Actor {
    process: Process,
    machine: UsiMachine,
    /// `usiok` を受信したかどうか
    named: bool,
    names: HashMap<Ticket, Answer<EngineInfo>>,
    texts: HashMap<Ticket, Answer<Vec<String>>>,
    stops: HashMap<Ticket, Answer<StopReply>>,
    search: Option<(SearchId, mpsc::UnboundedSender<SearchLine>)>,
    /// 強制終了の後は `None` である。送信側がなくなると、標準入力が閉じる
    writer: Option<mpsc::UnboundedSender<GuiCommand>>,
    queued: u64,
    status: watch::Sender<Status>,
}

type Answer<T> = oneshot::Sender<Result<T, EngineError>>;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
struct Status {
    end: Option<EngineEnd>,
    searching: bool,
}

/// 標準入力への書き込みの進行
#[derive(Debug, Clone, Default)]
struct Written {
    lines: u64,
    failure: Option<WriteFailure>,
}

#[derive(Debug, Clone)]
enum WriteFailure {
    Stalled,
    Io(String),
}

/// 1回の探索の行を受信する値。探索の終了の後は `next` が `None` を返す
#[derive(Debug)]
pub struct SearchLines {
    id: SearchId,
    lines: mpsc::UnboundedReceiver<SearchLine>,
}

impl SearchLines {
    /// 次の行を待って返す。エンジンの出力が終了した場合は `None` を返す。
    ///
    /// 途中で future をドロップしても、行は失われないので、`select!` で使用できる。
    pub async fn next(&mut self) -> Option<SearchLine> {
        self.lines.recv().await
    }
}

/// 探索の停止の結果
#[derive(Debug)]
pub enum StopAnswer {
    /// エンジンが `bestmove`（詰み探索の場合は `checkmate` も）を返した。停止する前に探索が完了していた場合を
    /// 含む。次の探索を開始できる
    Answered(StopReply),
    /// 上限の時間までに `bestmove` が返らなかった
    Unanswered(LateAnswer),
    /// `stop` を書き込めなかった、または待っている間にエンジンの出力が終了した。`stop` の書き込みが上限を
    /// 超えた場合（`EngineError::Timeout`）を含む
    Unreachable(EngineError),
}

/// `stop` に上限の時間までに返らなかった `bestmove` を待つ値。プロセスを所有しない
#[derive(Debug)]
pub struct LateAnswer(oneshot::Receiver<Result<StopReply, EngineError>>);

impl LateAnswer {
    /// 遅れた `bestmove`、またはプロセスの終了を待つ。上限の時間はない。
    pub async fn wait(self) {
        match self.0.await {
            Ok(Ok(_)) => log::info!(target: LOGT, "stop: the engine answered late"),
            Ok(Err(e)) => log::debug!(target: LOGT, "stop: ended before a late answer: {e}"),
            Err(_) => log::debug!(target: LOGT, "stop: dropped before a late answer"),
        }
    }
}

/// プロセスの終了を待つ値。プロセスを所有しない
#[derive(Debug)]
pub struct EndWatch {
    status: watch::Receiver<Status>,
    diagnostics: Diagnostics,
}

impl EndWatch {
    /// 終了を待って、理由を返す。終了済みの場合は、すぐに返る。上限の時間はない。
    pub async fn wait(&mut self) -> EngineEnd {
        let ended = self.status.wait_for(|status| status.end.is_some()).await;
        ended
            .ok()
            .and_then(|status| status.end)
            .unwrap_or(EngineEnd::Requested)
    }

    /// 終了したエンジンの直前の出力の要約を返す。
    pub async fn final_output(&self) -> Option<String> {
        self.diagnostics.final_output().await
    }
}

impl Usi {
    /// 起動したプロセスとの通信を開始する。エンジンには何も送らない。
    pub fn attach(process: Process, pipes: Pipes) -> Self {
        let (actor, inputs) = mpsc::unbounded_channel();
        let (writer, commands) = mpsc::unbounded_channel();
        let (written, progress) = watch::channel(Written::default());
        let (status, seen) = watch::channel(Status::default());
        let usi = Self {
            actor,
            status: seen,
            written: progress,
            killer: process.killer(),
            diagnostics: process.diagnostics(),
        };
        tokio::spawn(write_commands(
            pipes.stdin,
            commands,
            written,
            usi.actor.downgrade(),
        ));
        tokio::spawn(read_output(pipes.stdout, usi.actor.downgrade()));
        let actor = Actor {
            process,
            machine: UsiMachine::new(),
            named: false,
            names: HashMap::new(),
            texts: HashMap::new(),
            stops: HashMap::new(),
            search: None,
            writer: Some(writer),
            queued: 0,
            status,
        };
        tokio::spawn(actor.run(inputs));
        usi
    }

    /// エンジンの情報を返す。最初の呼び出しは `usi` を送って `usiok` を待つ。2回目からは、保持している値を返す。
    ///
    /// # エラー
    ///
    /// `limit` までに `usiok` が返らない場合は、`EngineError::Timeout` ではなく、`StartupReason::NoUsiOk` の
    /// `EngineError::StartupFailed` を返す。`id name` がない応答は `StartupReason::NoIdName` を返す。
    pub async fn identify(&self, limit: Duration) -> Result<EngineInfo, EngineError> {
        let (answer, answered) = oneshot::channel();
        let asked = self
            .ask(|actor| {
                Ok(match actor.machine.identify()? {
                    Asked::Done(info) => Some(EngineInfo::from(info)),
                    Asked::Waiting(ticket) => {
                        actor.names.insert(ticket, answer);
                        None
                    }
                })
            })
            .await;
        let answered = match asked {
            Ok((Some(info), _)) => return Ok(info),
            Ok((None, line)) => self.answer(line, answered, Some(limit)).await,
            Err(e) => Err(e),
        };
        match answered {
            Ok(Some(info)) => Ok(info),
            Ok(None) => {
                let reason = StartupReason::NoUsiOk { waited: limit };
                Err(self
                    .explain(EngineError::StartupFailed(reason.into()))
                    .await)
            }
            Err(e) => Err(self.explain(e).await),
        }
    }

    /// `options` を順に `setoption` で送り、`isready` を送って、`readyok` を待つ。戻り値は、`readyok` までに
    /// エンジンが返した `info string` の文である。
    ///
    /// `isready` は、2回目からの呼び出しでも送る。`deadline` は全体の期限、`ready_limit` は `readyok` を待つ
    /// 時間の上限で、`None` は上限がないことを示す。`setoption` で送れない名前の値は、送らないでログに出力する。
    ///
    /// # エラー
    ///
    /// 期限または上限を超えた場合は `EngineError::Timeout`、待っている間にアプリがプロセスを終了させた場合は
    /// `EngineError::Cancelled`、名前または値が改行を含む場合は `EngineError::InvalidState` を返す。エンジンが終了
    /// した場合は、直前の出力を含むエラーを返す。
    pub async fn prepare(
        &self,
        options: &[SetOptionValue],
        deadline: Option<Instant>,
        ready_limit: Option<Duration>,
    ) -> Result<Vec<String>, EngineError> {
        let what = if options.is_empty() {
            "the engine said readyok"
        } else {
            "the options were sent"
        };
        let left = deadline.map(|at| remaining(at, what)).transpose()?;
        let limit = left.into_iter().chain(ready_limit).min();
        let options = sendable(options)?;
        let (answer, answered) = oneshot::channel();
        let asked = self
            .ask(move |actor| {
                let ticket = actor.machine.prepare(&options)?;
                actor.texts.insert(ticket, answer);
                Ok(())
            })
            .await;
        let answered = match asked {
            Ok(((), line)) => self.answer(line, answered, limit).await,
            Err(e) => Err(e),
        };
        match answered {
            Ok(Some(texts)) => Ok(texts),
            Ok(None) => Err(EngineError::Timeout(format!(
                "{TIMED_OUT} waiting for readyok"
            ))),
            Err(e) => Err(self.explain(e).await),
        }
    }

    /// `setoption` を1つ送り、`usi` を送って `usiok` を待つ。戻り値は、`usiok` までにエンジンが返した
    /// `info string` の文である。`limit` までに `usiok` が返らない場合は `None` を返す。
    ///
    /// `isready` を送らないので、エンジンは評価関数を読み込まない。`readyok` の前に呼び出す。`None` を返した
    /// 後も、`prepare` を呼び出せる。
    ///
    /// # エラー
    ///
    /// `setoption` で送れない値は `EngineError::InvalidState` を返す。書き込みの失敗と、`usiok` の前の
    /// プロセスの終了も返す。
    pub async fn check_value(
        &self,
        option: &SetOptionValue,
        limit: Duration,
    ) -> Result<Option<Vec<String>>, EngineError> {
        let option = set_option(option)?;
        let (answer, answered) = oneshot::channel();
        let asked = self
            .ask(|actor| {
                let ticket = actor.machine.check_value(option)?;
                actor.texts.insert(ticket, answer);
                Ok(())
            })
            .await;
        let answered = match asked {
            Ok(((), line)) => self.answer(line, answered, Some(limit)).await,
            Err(e) => Err(e),
        };
        match answered {
            Ok(texts) => Ok(texts),
            Err(e) => Err(self.explain(e).await),
        }
    }

    /// `usinewgame` を送る。`prepare` の後に呼び出す。
    ///
    /// # エラー
    ///
    /// `readyok` の前と、探索の実行中は `EngineError::InvalidState` を返す。
    pub async fn new_game(&self) -> Result<(), EngineError> {
        let ((), line) = self.ask(|actor| actor.machine.new_game()).await?;
        self.wait_written(line).await
    }

    /// `gameover` を送る。
    ///
    /// # エラー
    ///
    /// 探索の実行中と、`stop` の `bestmove` を待っている間は、`EngineError::InvalidState` を返す。USI が、
    /// 探索中の `gameover` を認めていないためである。
    pub async fn game_over(&self, result: GameResult) -> Result<(), EngineError> {
        let ((), line) = self
            .ask(move |actor| actor.machine.game_over(result))
            .await?;
        self.wait_written(line).await
    }

    /// `position` と `go` を送って、探索を開始する。`position` は SFEN で、`moves` と指し手を続けてよい。
    ///
    /// 前の探索が終了していない場合は、`PREVIOUS_SEARCH_LIMIT` まで待つ。書き込みが完了した時点で返る。
    ///
    /// # エラー
    ///
    /// `readyok` の前、前の探索が上限の時間までに終了しない場合、`position` を読み取れない場合は、何も
    /// 書き込まないで `EngineError::InvalidState` を返す。書き込みの失敗と、終了したプロセスも返す。
    pub async fn search(&self, position: &str, go: GoParams) -> Result<SearchLines, EngineError> {
        let position = usi_position(position)?;
        let mut status = self.status.clone();
        let ended = status.wait_for(|status| !status.searching || status.end.is_some());
        match tokio::time::timeout(PREVIOUS_SEARCH_LIMIT, ended).await {
            Ok(Ok(_) | Err(_)) => {}
            Err(_) => log::warn!(
                target: LOGT,
                "search: the previous search did not end within {PREVIOUS_SEARCH_LIMIT:?}"
            ),
        }
        let (lines, line) = self
            .ask(move |actor| {
                let id = actor.machine.search(position, go)?;
                let (sender, lines) = mpsc::unbounded_channel();
                actor.search = Some((id, sender));
                Ok(SearchLines { id, lines })
            })
            .await?;
        self.wait_written(line).await?;
        Ok(lines)
    }

    /// `ponderhit` を送って、先読みを指し手の探索にする。
    ///
    /// # エラー
    ///
    /// 先読みではない探索と、`bestmove` を返した探索には `EngineError::InvalidState` を返す。
    pub async fn ponderhit(&self, search: &SearchLines) -> Result<(), EngineError> {
        let id = search.id;
        let ((), line) = self.ask(move |actor| actor.machine.ponderhit(id)).await?;
        self.wait_written(line).await
    }

    /// `stop` を送って、`bestmove`（詰み探索の場合は `checkmate` も）を `limit` まで待つ。
    pub async fn stop(&self, search: SearchLines, limit: Duration) -> StopAnswer {
        let (answer, mut answered) = oneshot::channel();
        let asked = self
            .ask(move |actor| {
                let asked = actor.machine.stop(search.id)?;
                if let Asked::Waiting(ticket) = asked {
                    actor.stops.insert(ticket, answer);
                }
                Ok(matches!(asked, Asked::Waiting(_)))
            })
            .await;
        let written = match asked {
            Ok((true, line)) => self.wait_written(line).await,
            Ok((false, _)) => return StopAnswer::Answered(StopReply::AlreadyAnswered),
            Err(e) => Err(e),
        };
        if let Err(e) = written {
            return StopAnswer::Unreachable(e);
        }
        match tokio::time::timeout(limit, &mut answered).await {
            Ok(Ok(Ok(reply))) => StopAnswer::Answered(reply),
            Ok(Ok(Err(e))) => StopAnswer::Unreachable(e),
            Ok(Err(_)) => StopAnswer::Unreachable(self.cannot_reach()),
            Err(_) => StopAnswer::Unanswered(LateAnswer(answered)),
        }
    }

    /// プロセスが終了していないで、探索も実行していない場合に真を返す。`stop` の `bestmove` を待っている間は
    /// 偽を返す。
    pub fn is_idle(&self) -> bool {
        *self.status.borrow() == Status::default()
    }

    pub fn has_ended(&self) -> bool {
        self.status.borrow().end.is_some()
    }

    /// プロセスを所有しないで、直前の出力を読み取る値を返す。
    pub fn diagnostics(&self) -> Diagnostics {
        self.diagnostics.clone()
    }

    pub fn killer(&self) -> Killer {
        self.killer.clone()
    }

    pub fn end_watch(&self) -> EndWatch {
        EndWatch {
            status: self.status.clone(),
            diagnostics: self.diagnostics.clone(),
        }
    }

    /// `request` をアクターで実行して、戻り値と、`request` が書き込みを依頼した最後の行の番号を返す。
    async fn ask<T: Send + 'static>(
        &self,
        request: impl FnOnce(&mut Actor) -> Result<T, UsiMachineError> + Send + 'static,
    ) -> Result<(T, u64), EngineError> {
        let (reply, replied) = oneshot::channel();
        let input = move |actor: &mut Actor| {
            let asked = actor.step(request);
            let _ = reply.send(asked.map(|value| (value, actor.queued)));
        };
        if self.actor.send(Box::new(input)).is_err() {
            return Err(self.cannot_reach());
        }
        match replied.await {
            Ok(asked) => asked.map_err(engine_error),
            Err(_) => Err(self.cannot_reach()),
        }
    }

    async fn wait_written(&self, line: u64) -> Result<(), EngineError> {
        let mut written = self.written.clone();
        let seen = written
            .wait_for(|written| written.lines >= line || written.failure.is_some())
            .await;
        match seen.as_deref() {
            Ok(written) if written.lines >= line => Ok(()),
            Ok(Written {
                failure: Some(WriteFailure::Io(why)),
                ..
            }) => Err(EngineError::communication(why.as_str())),
            Ok(_) => Err(EngineError::Timeout(format!(
                "{TIMED_OUT} accepting the write; it may still arrive"
            ))),
            Err(_) => Err(self.cannot_reach()),
        }
    }

    /// `line` までの書き込みと、応答を待つ。`limit` までに応答がない場合は `None` を返す。
    async fn answer<T>(
        &self,
        line: u64,
        mut answered: oneshot::Receiver<Result<T, EngineError>>,
        limit: Option<Duration>,
    ) -> Result<Option<T>, EngineError> {
        let limit = limit.map(|limit| tokio::time::Instant::now() + limit);
        match self.wait_written(line).await {
            Ok(()) => {}
            Err(stalled @ EngineError::Timeout(_)) => return Err(stalled),
            Err(unwritten) => {
                return match answered.try_recv() {
                    Ok(Err(reason)) => Err(reason),
                    Ok(Ok(_)) | Err(_) => Err(unwritten),
                }
            }
        }
        let answered = match limit {
            None => answered.await,
            Some(limit) => match tokio::time::timeout_at(limit, answered).await {
                Ok(answered) => answered,
                Err(_) => return Ok(None),
            },
        };
        answered
            .unwrap_or_else(|_| Err(self.cannot_reach()))
            .map(Some)
    }

    fn cannot_reach(&self) -> EngineError {
        let end = self.status.borrow().end.unwrap_or(EngineEnd::Requested);
        engine_error(UsiMachineError::Closed(end))
    }

    /// 起動と通信の失敗に、エンジンの直前の出力を加える。
    async fn explain(&self, error: EngineError) -> EngineError {
        if error.last_output().is_some() || !error.has_output() {
            return error;
        }
        let ended = self.has_ended() || self.diagnostics.has_exited();
        let output = if ended {
            self.diagnostics.final_output().await
        } else {
            self.diagnostics.recent_output()
        };
        error.with_last_output(output)
    }
}

impl Actor {
    async fn run(mut self, mut inputs: mpsc::UnboundedReceiver<Input>) {
        let mut ending = self.process.ending();
        loop {
            // 強制終了の依頼は、出力の終了より先に処理する。順序が逆になると、エンジンが自分で終了したと判定する。
            tokio::select! {
                biased;
                Ok(()) = ending.changed() => {
                    let how = *ending.borrow_and_update();
                    self.on_ending(how);
                }
                input = inputs.recv() => match input {
                    Some(input) => input(&mut self),
                    None => break,
                },
            }
        }
        log::debug!(target: LOGT, "actor: the owner is gone; ending the engine");
    }

    fn on_ending(&mut self, how: Option<Ending>) {
        match how {
            Some(Ending::Quit) if self.named => self.step(|actor| actor.machine.quit()),
            Some(Ending::Quit) => self.process.killer().request_kill(),
            Some(Ending::Kill) => self.step(|actor| actor.machine.kill()),
            None => {}
        }
    }

    /// `input` を実行して、状態機械が依頼した処理を、依頼した順に実行する。
    fn step<T>(&mut self, input: impl FnOnce(&mut Self) -> T) -> T {
        let result = input(self);
        for effect in self.machine.take_effects() {
            self.perform(effect);
        }
        let status = Status {
            end: self.machine.end(),
            searching: self.machine.is_searching(),
        };
        self.status.send_replace(status);
        result
    }

    fn perform(&mut self, effect: Effect) {
        fn reply<T>(answer: Option<Answer<T>>, value: Result<T, UsiMachineError>) {
            if let Some(answer) = answer {
                let _ = answer.send(value.map_err(engine_error));
            }
        }
        match effect {
            Effect::Write(command) => {
                self.queued += 1;
                if let Some(writer) = &self.writer {
                    let _ = writer.send(command);
                }
            }
            Effect::Named(ticket, answer) => {
                self.named |= answer.is_ok();
                reply(self.names.remove(&ticket), answer.map(EngineInfo::from));
            }
            Effect::Prepared(ticket, answer) | Effect::Checked(ticket, answer) => {
                reply(self.texts.remove(&ticket), answer);
            }
            Effect::Stopped(ticket, answer) => reply(self.stops.remove(&ticket), answer),
            Effect::ToSearch(id, line) => {
                if let Some((_, lines)) = self.search.as_ref().filter(|(search, _)| *search == id) {
                    let _ = lines.send(line);
                }
            }
            Effect::SearchEnded(id) => {
                self.search.take_if(|(search, _)| *search == id);
            }
            Effect::Kill => self.writer = None,
            Effect::Note(text) => log::warn!(target: LOGT, "{text}"),
        }
    }

    fn on_output_ended(&mut self) {
        self.step(|actor| actor.machine.on_output_end());
        if self.machine.end() == Some(EngineEnd::Requested) {
            return;
        }
        let diagnostics = self.process.diagnostics();
        tokio::spawn(async move {
            log::warn!(target: LOGT, "{}", diagnostics.output_ended_line().await);
        });
    }
}

async fn write_commands(
    mut stdin: Stdin,
    mut commands: mpsc::UnboundedReceiver<GuiCommand>,
    written: watch::Sender<Written>,
    actor: mpsc::WeakUnboundedSender<Input>,
) {
    while let Some(command) = commands.recv().await {
        let summary = cmd_summary(&command);
        let line = format!("{command}\n");
        let mut write = std::pin::pin!(async {
            stdin.write_all(line.as_bytes()).await?;
            stdin.flush().await
        });
        let failure = match tokio::time::timeout(WRITE_TIMEOUT, &mut write).await {
            Ok(Ok(())) => {
                written.send_modify(|written| written.lines += 1);
                continue;
            }
            Ok(Err(e)) => WriteFailure::Io(with_cause(&e)),
            Err(_) => WriteFailure::Stalled,
        };
        log::warn!(target: LOGT, "write: failed cmd={summary}: {failure:?}");
        let publish = {
            let failure = failure.clone();
            move || written.send_modify(|written| written.failure = Some(failure))
        };
        if matches!(failure, WriteFailure::Io(_)) {
            publish();
            return;
        }
        // 失敗を通知する前に、状態機械に停滞を記録する。通知を受け取った側の次のリクエストを、拒否するためである。
        let stalled = move |actor: &mut Actor| {
            actor.step(|actor| actor.machine.on_write_stalled());
            publish();
        };
        if let Some(actor) = actor.upgrade() {
            let _ = actor.send(Box::new(stalled));
        }
        // 途中で中止すると、行の一部だけがパイプに残る。
        let _ = write.await;
        while commands.recv().await.is_some() {}
        return;
    }
}

async fn read_output(mut output: OutputLines, actor: mpsc::WeakUnboundedSender<Input>) {
    let mut skipped = 0u64;
    let mut throttle = LogThrottle::new(SKIPPED_LINE_LOG_INTERVAL);
    while let Some(line) = output.next().await {
        if line.cut || is_unreadable(&line.text) {
            skipped += 1;
            if throttle.allow() {
                let last = shown(&line.text, MAX_SUMMARY_LEN);
                log::debug!(target: LOGT, "read: could not read {skipped} line(s); last: {last}");
                skipped = 0;
            }
        }
        let Some(actor) = actor.upgrade() else {
            return;
        };
        if is_passed_on(&line) {
            let _ = actor.send(Box::new(move |actor| {
                actor.step(|actor| actor.machine.on_line(&line.text));
            }));
        }
    }
    if let Some(actor) = actor.upgrade() {
        let _ = actor.send(Box::new(Actor::on_output_ended));
    }
}

// 上限を超えた部分を削除した行は、内容が不完全なので、読み取らない。`option` は残りの選択肢を使用できる。
// `checkmate` は、破棄すると、詰み探索が完了しない。
fn is_passed_on(line: &Line) -> bool {
    !line.cut
        || matches!(
            line.text.split_whitespace().next(),
            Some("option" | "checkmate")
        )
}

fn is_unreadable(line: &str) -> bool {
    matches!(
        line.parse::<EngineCommand>(),
        Err(e) if !matches!(e, InvalidUsiMessageError::UnknownCommand(_))
    )
}

fn engine_error(error: UsiMachineError) -> EngineError {
    let text = error.to_string();
    match error {
        UsiMachineError::Closed(_)
        | UsiMachineError::EndedBeforeUsiOk
        | UsiMachineError::EndedBeforeReady
        | UsiMachineError::EndedWhileChecking(_) => EngineError::communication(text),
        UsiMachineError::StoppedBeforeUsiOk
        | UsiMachineError::StoppedBeforeReady
        | UsiMachineError::StoppedWhileChecking(_)
        | UsiMachineError::CheckGivenUp(_) => EngineError::Cancelled(text),
        UsiMachineError::NoIdName => EngineError::StartupFailed(StartupReason::NoIdName.into()),
        UsiMachineError::Refused { .. }
        | UsiMachineError::SearchNotEnded
        | UsiMachineError::NotPondering => EngineError::InvalidState(text),
    }
}

/// 名前を `setoption` で送れない値を除外する。改行を含む値がある場合は、全体を拒否する。
fn sendable(options: &[SetOptionValue]) -> Result<Vec<SetOption>, EngineError> {
    let mut sendable = Vec::with_capacity(options.len());
    for option in options {
        match set_option(option) {
            Ok(option) => sendable.push(option),
            Err(e) if breaks_usi_line(&option.name) || breaks_usi_line(&option.value) => {
                return Err(e)
            }
            Err(e) => log::warn!(target: LOGT, "prepare: not sent: {e}"),
        }
    }
    Ok(sendable)
}

// エンジンが行を読み取ったときに別の名前になる名前（空の名前、前後の空白、連続する空白、語 `value` を含む名前）を、
// `SetOption::new` が拒否する。
fn set_option(option: &SetOptionValue) -> Result<SetOption, EngineError> {
    let refused = |why: &str| {
        let name = shown(&option.name, MAX_SUMMARY_LEN);
        EngineError::InvalidState(format!(
            "refusing option '{name}' that USI cannot write: {why}"
        ))
    };
    if breaks_usi_line(&option.name) || breaks_usi_line(&option.value) {
        return Err(refused("it contains a line break"));
    }
    SetOption::new(option.name.as_str(), Some(option.value.clone()))
        .map_err(|e| refused(&e.to_string()))
}

fn usi_position(position: &str) -> Result<UsiPosition, EngineError> {
    let refused = |why: &str| {
        EngineError::InvalidState(format!("refusing a position that USI cannot write: {why}"))
    };
    if breaks_usi_line(position) {
        return Err(refused("it contains a line break"));
    }
    format!("sfen {position}")
        .parse()
        .map_err(|e: <UsiPosition as std::str::FromStr>::Err| refused(&e.to_string()))
}

#[cfg(unix)]
#[cfg(test)]
pub mod tests {
    use oxshogi_usi::{BestMove, InfoField, MateAnswer, MateLimit};
    use test_support::dir::temp_dir;

    use super::*;
    use crate::engine::process::script::{sent_lines, start_script, usi_body};
    use crate::engine::process::Processes;

    pub const HIRATE: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
    const V900: &str = include_str!("../../tests/fixtures/usi/yaneuraou-v900.usi.txt");
    const LONG: Duration = Duration::from_secs(10);
    const SHORT: Duration = Duration::from_millis(200);

    struct Bench {
        dir: std::path::PathBuf,
        processes: Processes,
        usi: Option<Usi>,
    }

    impl Bench {
        /// `cases` は、受信した行ごとの応答を定義する `case` の分岐である。
        async fn start(tag: &str, cases: &str) -> Self {
            Self::run(tag, &usi_body(cases)).await
        }

        async fn run(tag: &str, body: &str) -> Self {
            let dir = temp_dir(tag);
            let processes = Processes::new();
            let (process, pipes) = start_script(&processes, &dir, body).await;
            Self {
                dir,
                processes,
                usi: Some(Usi::attach(process, pipes)),
            }
        }

        async fn ready(tag: &str, cases: &str) -> Self {
            let bench = Self::start(tag, cases).await;
            bench.identify(LONG).await.expect("usiok");
            bench.prepare(&[], None, None).await.expect("readyok");
            bench
        }

        fn sent(&self) -> Vec<String> {
            sent_lines(&self.dir)
        }

        async fn sent_count(&self, count: usize) -> Vec<String> {
            for _ in 0..500 {
                if self.sent().len() >= count {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            self.sent()
        }

        async fn ends(&self) {
            for _ in 0..500 {
                if self.processes.count() == 0 {
                    return;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            panic!("プロセスが残っている");
        }
    }

    impl std::ops::Deref for Bench {
        type Target = Usi;

        fn deref(&self) -> &Usi {
            self.usi.as_ref().expect("ドロップした後に使用した")
        }
    }

    impl Drop for Bench {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    fn option(name: &str, value: &str) -> SetOptionValue {
        SetOptionValue {
            name: name.to_string(),
            value: value.to_string(),
        }
    }

    fn infinite() -> GoParams {
        GoParams {
            infinite: true,
            ..GoParams::default()
        }
    }

    fn mate() -> GoParams {
        GoParams {
            mate: Some(MateLimit::Infinite),
            ..GoParams::default()
        }
    }

    async fn next(lines: &mut SearchLines) -> Option<SearchLine> {
        tokio::time::timeout(LONG, lines.next())
            .await
            .expect("行が届かない")
    }

    #[tokio::test]
    async fn each_procedure_writes_its_own_lines() {
        let usi = Bench::ready("usi-procedures", "").await;
        usi.new_game().await.expect("usinewgame");
        let mut lines = usi.search(HIRATE, infinite()).await.expect("go");
        assert!(!usi.is_idle());
        let refused = usi.game_over(GameResult::Win).await;
        assert!(matches!(refused, Err(EngineError::InvalidState(_))));
        assert_eq!(
            next(&mut lines).await,
            Some(SearchLine::Info(vec![InfoField::Depth(1)]))
        );
        let stopped = usi.stop(lines, LONG).await;
        assert!(matches!(stopped, StopAnswer::Answered(StopReply::BestMove)));
        assert!(usi.is_idle());
        usi.game_over(GameResult::Win).await.expect("gameover");
        let position = format!("position sfen {HIRATE}");
        let expected = [
            "usi",
            "isready",
            "usinewgame",
            &position,
            "go infinite",
            "stop",
            "gameover win",
        ];
        assert_eq!(usi.sent_count(expected.len()).await, expected);
    }

    #[tokio::test]
    async fn the_declaration_is_read_whole_and_kept() {
        let declared = temp_dir("usi-declared-text");
        let file = declared.join("usi.txt");
        let vars: String = (0..200).map(|i| format!(" var {i}")).collect();
        let text = V900.replace(
            "usiok",
            &format!(
                "option name Book Path type string default a b\noption\tname\tTab\ttype\tcheck\tdefault\ttrue\n\
                 option name Many type combo default 0{vars}\nusiok\noption name Late type button"
            ),
        );
        std::fs::write(&file, text).expect("書けない");
        let usi = Bench::start("usi-declared", &format!("usi) cat '{}';;", file.display())).await;
        let info = usi.identify(LONG).await.expect("usiok");
        assert_eq!(info.options.len(), 42);
        let find = |name: &str| {
            info.options
                .iter()
                .find(|o| o.name == name)
                .expect("option")
        };
        assert_eq!(find("Book Path").default_value.as_deref(), Some("a b"));
        assert_eq!(find("Tab").default_value.as_deref(), Some("true"));
        usi.prepare(&[], None, None).await.expect("readyok");
        let again = usi.identify(LONG).await.expect("保持した値");
        assert_eq!(again.options.len(), 42, "usiok の後の option は加えない");
        assert_eq!(usi.sent().iter().filter(|line| *line == "usi").count(), 1);
        let _ = std::fs::remove_dir_all(&declared);
    }

    #[tokio::test]
    async fn a_program_that_is_not_an_engine_fails_with_its_reason() {
        let silent = Bench::run("usi-silent", "cat > /dev/null").await;
        let error = silent.identify(SHORT).await.expect_err("usiok がない");
        assert_eq!(
            error.to_string(),
            "Engine startup failed: the engine did not answer `usi` with `usiok` in 200ms; \
             the file may not be a USI engine"
        );
        let nameless = Bench::start("usi-nameless", "usi) echo usiok;;").await;
        let error = nameless.identify(LONG).await.expect_err("名前がない");
        assert!(error.to_string().starts_with(
            "Engine startup failed: the engine did not send `id name` before `usiok`"
        ));
        let dead = Bench::run("usi-dead", "echo 'dyld: no lib' >&2; exit 1").await;
        let error = dead.identify(LONG).await.expect_err("終了した");
        assert!(
            matches!(error, EngineError::CommunicationFailed(_)),
            "{error}"
        );
        assert_eq!(error.last_output(), Some("stderr: dyld: no lib"));
    }

    #[tokio::test]
    async fn reading_goes_on_past_lines_it_cannot_read() {
        let usi = Bench::start(
            "usi-unreadable",
            r"usi) printf 'info depth 99999999999999999999999\n\n\377\nid name T\nusiok\n';;",
        )
        .await;
        assert_eq!(usi.identify(LONG).await.expect("usiok").name, "T");
    }

    #[tokio::test]
    async fn options_go_in_order_and_isready_goes_every_time() {
        let usi = Bench::start(
            "usi-options",
            "isready) echo 'info string reading book'; echo 'info depth 1'; echo 'info string loaded'; echo readyok;;",
        )
        .await;
        usi.identify(LONG).await.expect("usiok");
        let path = r"C:\Users\me\将棋 エンジン\eval  dir";
        let first = [
            option("B", "1"),
            option("Max value", "3"),
            option("EvalDir", path),
        ];
        let texts = usi.prepare(&first, None, None).await.expect("readyok");
        assert_eq!(texts, ["reading book", "loaded"]);
        usi.prepare(&[option("C", "3")], None, None)
            .await
            .expect("readyok");
        let expected = [
            "usi",
            "setoption name B value 1",
            &format!("setoption name EvalDir value {path}"),
            "isready",
            "setoption name C value 3",
            "isready",
        ];
        assert_eq!(usi.sent(), expected);
    }

    #[test]
    fn text_that_breaks_the_line_is_refused() {
        for code in 0u8..=0x7f {
            let ch = char::from(code);
            let breaks = matches!(ch, '\n' | '\r' | '\0');
            let value = format!("a{ch}b");
            assert_eq!(
                set_option(&option("X", &value)).is_err(),
                breaks,
                "{code:#x}"
            );
            if breaks {
                assert!(sendable(&[option("X", &value)]).is_err());
                assert!(sendable(&[option(&value, "1")]).is_err());
                assert!(usi_position(&format!("{HIRATE}{ch}moves 7g7f")).is_err());
            }
        }
        for name in ["", " a", "a  b", "Max value"] {
            assert!(set_option(&option(name, "1")).is_err(), "{name:?}");
        }
    }

    #[test]
    fn a_position_is_a_sfen_with_moves() {
        let position = usi_position(&format!("{HIRATE} moves 7g7f 3c3d")).expect("局面");
        let line = GuiCommand::Position(position).to_string();
        assert_eq!(line, format!("position sfen {HIRATE} moves 7g7f 3c3d"));
        for refused in ["startpos", "not a sfen", &format!("{HIRATE} moves 5e5d")] {
            let error = usi_position(refused).expect_err(refused);
            assert!(matches!(error, EngineError::InvalidState(_)));
            let text = "refusing a position that USI cannot write: ";
            assert!(error.to_string().contains(text), "{error}");
        }
    }

    #[tokio::test]
    async fn preparing_fails_by_what_ended_it() {
        let slow = Bench::start("usi-ready-slow", "isready) ;;").await;
        slow.identify(LONG).await.expect("usiok");
        let error = slow
            .prepare(&[], None, Some(SHORT))
            .await
            .expect_err("上限");
        assert_eq!(error.to_text(), "timed out waiting for readyok");
        let passed = Some(Instant::now());
        let error = slow.prepare(&[option("A", "1")], passed, None).await;
        let error = error.expect_err("期限");
        assert_eq!(error.to_text(), "timed out before the options were sent");
        let killer = slow.killer();
        let (prepared, ()) = tokio::join!(slow.prepare(&[], None, None), async {
            slow.sent_count(3).await;
            killer.end(Ending::Kill).await;
        });
        assert!(
            matches!(prepared, Err(EngineError::Cancelled(_))),
            "{prepared:?}"
        );
        assert_eq!(
            slow.sent(),
            ["usi", "isready", "isready"],
            "期限の後は送らない"
        );

        let dying = Bench::start("usi-ready-dies", "isready) echo 'no nn.bin' >&2; exit 1;;").await;
        dying.identify(LONG).await.expect("usiok");
        let error = dying.prepare(&[], None, None).await.expect_err("終了した");
        assert_eq!(
            error.to_string(),
            "Communication failed: engine exited before it became ready (last output: id name T / usiok / stderr: no nn.bin)"
        );
        let again = dying.prepare(&[option("A", "1")], None, None).await;
        let again = again.expect_err("終了済み");
        assert!(again
            .last_output()
            .is_some_and(|output| output.contains("no nn.bin")));
    }

    #[tokio::test]
    async fn a_value_is_checked_by_the_text_before_usiok() {
        let usi = Bench::start("usi-check", r#"setoption*) echo "info string got $line";;"#).await;
        usi.identify(LONG).await.expect("usiok");
        let texts = usi.check_value(&option("BookFile", "/x.db"), LONG).await;
        assert_eq!(
            texts.expect("確認").expect("usiok"),
            ["got setoption name BookFile value /x.db"]
        );
        let silent = Bench::start("usi-check-silent", "setoption*) sleep 30;;").await;
        silent.identify(LONG).await.expect("usiok");
        let texts = silent
            .check_value(&option("BookFile", "/x.db"), SHORT)
            .await;
        assert_eq!(texts.expect("失敗ではない"), None);
    }

    #[tokio::test]
    async fn a_stalled_write_closes_the_engine_before_it_returns() {
        let usi = Bench::start("usi-stalled", "isready) echo readyok; sleep 30;;").await;
        usi.identify(LONG).await.expect("usiok");
        usi.prepare(&[], None, None).await.expect("readyok");
        let position = format!("{HIRATE} moves{}", " 7g7f 7c7d 7f7g 7d7c".repeat(100_000));
        let error = usi.search(&position, infinite()).await.expect_err("停滞");
        assert_eq!(
            error.to_text(),
            "timed out accepting the write; it may still arrive"
        );
        assert!(usi.has_ended());
        assert_eq!(usi.end_watch().wait().await, EngineEnd::Stalled);
        let error = usi.new_game().await.expect_err("停滞した後");
        assert_eq!(
            error.to_string(),
            "Communication failed: the engine stopped reading stdin; the process cannot be reached"
        );
    }

    #[tokio::test]
    async fn a_search_ends_with_its_last_line() {
        let usi = Bench::ready(
            "usi-search-lines",
            "go*) echo 'info depth 1'; echo 'bestmove 7g7f'; echo 'info depth 2';;",
        )
        .await;
        let mut lines = usi.search(HIRATE, infinite()).await.expect("go");
        assert_eq!(
            next(&mut lines).await,
            Some(SearchLine::Info(vec![InfoField::Depth(1)]))
        );
        let best = BestMove::Move {
            best: "7g7f".to_string(),
            ponder: None,
        };
        assert_eq!(next(&mut lines).await, Some(SearchLine::BestMove(best)));
        assert_eq!(next(&mut lines).await, None);
        let stopped = usi.stop(lines, LONG).await;
        assert!(matches!(
            stopped,
            StopAnswer::Answered(StopReply::AlreadyAnswered)
        ));
        usi.new_game().await.expect("探索は終了している");
        assert!(!usi.sent().iter().any(|line| line == "stop"));
    }

    #[tokio::test]
    async fn a_refused_position_writes_nothing() {
        let usi = Bench::ready("usi-bad-position", "").await;
        for position in ["bad\nline", "startpos"] {
            let refused = usi.search(position, infinite()).await;
            assert!(matches!(refused, Err(EngineError::InvalidState(_))));
        }
        let asked = Instant::now();
        usi.search(HIRATE, infinite()).await.expect("正しい局面");
        assert!(
            asked.elapsed() < PREVIOUS_SEARCH_LIMIT / 2,
            "前の探索を待った"
        );
        assert_eq!(usi.sent_count(4).await.len(), 4, "{:?}", usi.sent());
    }

    #[tokio::test]
    async fn a_late_answer_holds_back_the_next_search() {
        let usi = Bench::ready("usi-late", "stop) sleep 0.6; echo 'bestmove 7g7f';;").await;
        let lines = usi.search(HIRATE, infinite()).await.expect("go");
        let StopAnswer::Unanswered(late) = usi.stop(lines, SHORT).await else {
            panic!("応答した");
        };
        let mut lines = usi.search(HIRATE, infinite()).await.expect("2回目");
        late.wait().await;
        assert_eq!(
            next(&mut lines).await,
            Some(SearchLine::Info(vec![InfoField::Depth(1)])),
            "前の探索の bestmove を受信した"
        );
    }

    #[tokio::test]
    async fn an_engine_that_ends_on_stop_cannot_be_reached() {
        let usi = Bench::ready("usi-exits-on-stop", "stop) exit 0;;").await;
        let lines = usi.search(HIRATE, infinite()).await.expect("go");
        let StopAnswer::Unreachable(error) = usi.stop(lines, LONG).await else {
            panic!("応答した");
        };
        assert_eq!(
            error.to_string(),
            "Communication failed: engine output has ended; the process cannot be reached"
        );
        assert_eq!(usi.end_watch().wait().await, EngineEnd::Exited);
    }

    #[tokio::test]
    async fn a_search_cut_by_the_kill_is_not_an_exit() {
        let usi = Bench::ready("usi-killed", "").await;
        let mut lines = usi.search(HIRATE, infinite()).await.expect("go");
        usi.killer().end(Ending::Kill).await;
        while next(&mut lines).await.is_some() {}
        assert_eq!(usi.end_watch().wait().await, EngineEnd::Requested);
        let error = usi.new_game().await.expect_err("終了した");
        assert_eq!(
            error.to_string(),
            "Communication failed: engine process has been shut down"
        );
    }

    #[tokio::test]
    async fn quit_goes_only_to_an_engine_that_said_usiok() {
        let named = Bench::ready("usi-quit", "").await;
        named.killer().end(Ending::Quit).await;
        assert_eq!(named.sent(), ["usi", "isready", "quit"]);
        assert_eq!(named.end_watch().wait().await, EngineEnd::Requested);

        let unnamed = Bench::start("usi-quit-early", "usi) ;;").await;
        let killer = unnamed.killer();
        let (identified, ()) = tokio::join!(unnamed.identify(LONG), async {
            unnamed.sent_count(1).await;
            killer.end(Ending::Quit).await;
        });
        assert!(matches!(identified, Err(EngineError::Cancelled(_))));
        assert_eq!(unnamed.sent(), ["usi"]);
    }

    #[tokio::test]
    async fn dropping_the_owner_ends_the_process_in_every_state() {
        let mut idle = Bench::ready("usi-drop-idle", "").await;
        idle.usi = None;
        idle.ends().await;

        let mut searching = Bench::ready("usi-drop-search", "stop) ;;").await;
        let lines = searching.search(HIRATE, infinite()).await.expect("go");
        let StopAnswer::Unanswered(late) = searching.stop(lines, SHORT).await else {
            panic!("応答した");
        };
        let mut watch = searching.end_watch();
        searching.usi = None;
        searching.ends().await;
        late.wait().await;
        assert_eq!(watch.wait().await, EngineEnd::Requested);

        let mut loading = Bench::start("usi-drop-loading", "isready) ;;").await;
        loading.identify(LONG).await.expect("usiok");
        let prepared = tokio::time::timeout(SHORT, loading.prepare(&[], None, None)).await;
        prepared.expect_err("`readyok` を待っていない");
        loading.usi = None;
        loading.ends().await;
    }

    #[tokio::test]
    async fn only_a_ponder_search_takes_ponderhit_once() {
        let usi = Bench::ready("usi-ponderhit", "").await;
        let ponder = GoParams {
            ponder: true,
            ..infinite()
        };
        let lines = usi.search(HIRATE, ponder).await.expect("go ponder");
        usi.ponderhit(&lines).await.expect("ponderhit");
        assert!(usi.ponderhit(&lines).await.is_err());
        usi.stop(lines, LONG).await;
        let lines = usi.search(HIRATE, infinite()).await.expect("go");
        let error = usi.ponderhit(&lines).await.expect_err("先読みではない");
        assert!(matches!(error, EngineError::InvalidState(_)));
        let sent = usi.sent_count(8).await;
        assert_eq!(sent.iter().filter(|line| *line == "ponderhit").count(), 1);
    }

    #[tokio::test]
    async fn a_cut_info_line_is_dropped_and_a_cut_checkmate_line_is_kept() {
        let long = "head -c 2097152 /dev/zero | tr '\\0' 'a'";
        let usi = Bench::ready(
            "usi-cut",
            &format!(
                "'go infinite') printf 'info depth 9 pv '; {long}; echo; echo 'info depth 2';;\n\
                 'go mate infinite') printf 'checkmate '; {long}; echo;;"
            ),
        )
        .await;
        let mut lines = usi.search(HIRATE, infinite()).await.expect("go");
        assert_eq!(
            next(&mut lines).await,
            Some(SearchLine::Info(vec![InfoField::Depth(2)]))
        );
        usi.stop(lines, LONG).await;
        let mut lines = usi.search(HIRATE, mate()).await.expect("go mate");
        let Some(SearchLine::Checkmate(MateAnswer::Answer(_) | MateAnswer::Unreadable(_))) =
            next(&mut lines).await
        else {
            panic!("checkmate を破棄した");
        };
        assert!(usi.is_idle());
    }
}
