//! 1つのエンジンのプロセスとの USI の通信。状態機械（`oxshogi_usi::UsiMachine`）を保持するアクター、
//! 書き込みの順序、書き込みの停滞の検出、応答の対応付けを隠蔽する。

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

/// USI の行を分割する文字（LF、CR）または NUL を含むかどうかを返す。
///
/// USI は1行が1つのコマンドなので、改行を含む値を送ると、エンジンは別のコマンドとして処理する。
pub fn contains_usi_breaking_char(s: &str) -> bool {
    s.chars().any(|c| c == '\n' || c == '\r' || c == '\0')
}

fn check_writable(command: &GuiCommand) -> Result<(), EngineError> {
    if contains_usi_breaking_char(&command.to_string()) {
        return Err(EngineError::InvalidState(format!(
            "refusing to write a command that breaks the USI line format: {}",
            cmd_summary(command)
        )));
    }
    Ok(())
}

fn refuse_breaking_field(what: &str, text: &str) -> Result<(), EngineError> {
    if contains_usi_breaking_char(text) {
        return Err(EngineError::InvalidState(format!(
            "refusing {what} that breaks the USI line format"
        )));
    }
    Ok(())
}

const SETTLE_OUTPUT: Duration = Duration::from_millis(200);

const SKIPPED_LINE_LOG_INTERVAL: Duration = Duration::from_secs(10);

/// 1行の書き込みの上限の時間。超えた場合も、書き込みは後で完了する可能性がある。超えた後の書き込みは全部
/// 拒否する
pub const WRITE_TIMEOUT: Duration = Duration::from_secs(2);

const CLOSED_SEEN_LIMIT: Duration = Duration::from_secs(1);

/// `usi` を送ってから `usiok` を待つ時間の上限
pub const USI_OK_TIMEOUT: Duration = Duration::from_secs(30);

/// `isready` を送ってから `readyok` を待つ時間の上限。評価関数の読み込みの時間を含む
pub const READY_TIMEOUT: Duration = Duration::from_secs(120);

/// 子プロセスとの通信を開始して、手順のハンドルと、終了のハンドルを返す。
///
/// 2つのハンドルと、`Search` が保持するハンドルを全部ドロップすると、子プロセスを終了させる。
///
/// # パニック
///
/// tokio のランタイムの外で呼び出すと、パニックする。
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

/// USI の手順を実行するハンドル。全部のハンドルをドロップすると、子プロセスを終了させる。プロセスを終了させる関数は
/// `EngineShutdown` にある
#[derive(Debug, Clone)]
pub struct UsiProtocol {
    handle: Handle,
}

/// プロセスを終了させるハンドル。`EngineRegistry` だけが保持する
#[derive(Debug, Clone)]
pub struct EngineShutdown {
    handle: Handle,
}

#[derive(Debug, Clone)]
struct Handle {
    inputs: mpsc::UnboundedSender<Input>,
    status: watch::Receiver<Status>,
    diagnostics: ChildDiagnostics,
}

enum Input {
    Ask(Request),
    Line { raw: String },
    OutputEnded,
    WriteStalled,
}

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
    DropSearch {
        id: SearchId,
    },
    Quit {
        reply: Reply<()>,
    },
    Kill {
        reply: oneshot::Sender<Result<(), KillOutcome>>,
    },
    #[cfg(test)]
    Write {
        command: GuiCommand,
        reply: Reply<()>,
    },
}

type Reply<T> = oneshot::Sender<(Result<T, EngineError>, Written)>;

enum Waiter {
    Named(oneshot::Sender<Result<EngineInfo, EngineError>>),
    Prepared(oneshot::Sender<Result<Vec<String>, EngineError>>),
    Checked(oneshot::Sender<Result<Vec<String>, EngineError>>),
    Stopped(oneshot::Sender<Result<StopReply, EngineError>>),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Status {
    end: Option<EngineEnd>,
    searching: bool,
    unreachable: EngineEnd,
}

#[must_use]
#[derive(Default)]
struct Written {
    replies: Vec<Result<oneshot::Receiver<Result<(), EngineError>>, EngineError>>,
    kill: bool,
}

struct UsiActor {
    child: EngineChild,
    machine: UsiMachine,
    waiters: HashMap<Ticket, Waiter>,
    search: Option<(SearchId, mpsc::UnboundedSender<SearchLine>)>,
    writer: mpsc::UnboundedSender<WriteJob>,
    status: watch::Sender<Status>,
    inputs: WeakUnboundedSender<Input>,
}

async fn run_actor(mut actor: UsiActor, mut inputs: mpsc::UnboundedReceiver<Input>) {
    while let Some(input) = inputs.recv().await {
        actor.handle(input);
    }
    let ((), _dropped_with_the_child) = actor.step(|actor| actor.machine.kill());
    log::debug!(target: LOGT, "actor: every handle is gone; ending the engine");
}

/// プロセスの終了を待つ値。この値を保持していても、全部のハンドルをドロップすると、子プロセスが終了する
pub struct EngineEndWatch {
    diagnostics: ChildDiagnostics,
    status: watch::Receiver<Status>,
}

impl EngineEndWatch {
    /// 終了を待って、理由を返す。終了済みの場合は、すぐに返る。上限の時間はない。
    pub async fn wait(&mut self) -> EngineEnd {
        let end = match self.status.wait_for(|status| status.end.is_some()).await {
            Ok(status) => status.end,
            Err(_) => None,
        };
        end.unwrap_or(EngineEnd::Requested)
    }

    /// 終了済みの場合に、理由を返す。
    pub fn ended(&self) -> Option<EngineEnd> {
        self.status.borrow().end
    }

    /// 終了したエンジンの直前の出力の要約を返す。標準エラー出力の読み取りの完了を、短い時間だけ待つ。
    pub async fn final_output(&self) -> Option<String> {
        self.diagnostics.settle_output(SETTLE_OUTPUT).await;
        summarize_recent(&self.diagnostics.recent_lines())
    }
}

struct WriteJob {
    command: GuiCommand,
    reply: oneshot::Sender<Result<(), EngineError>>,
}

async fn run_writer(
    writer: Option<ChildWriter>,
    mut jobs: mpsc::UnboundedReceiver<WriteJob>,
    actor: WeakUnboundedSender<Input>,
) {
    let writer = writer.map(Arc::new);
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
                Err(e) if e.kind() == std::io::ErrorKind::NotConnected => {
                    Err(EngineError::NotInitialized(GONE.to_string()))
                }
                Err(e) => Err(EngineError::CommunicationFailed(with_cause(&e).into())),
            }
        });

        let written = match tokio::time::timeout(WRITE_TIMEOUT, write).await {
            Ok(Ok(result)) => result,
            Ok(Err(e)) => Err(EngineError::CommunicationFailed(
                format!("write task failed: {e}").into(),
            )),
            Err(_) => {
                stalled = true;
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
    fn handle(&mut self, input: Input) {
        match input {
            Input::Ask(request) => self.answer(request),
            Input::Line { raw } => {
                let ((), _nobody_waits) = self.step(|actor| actor.machine.on_line(&raw));
            }
            Input::OutputEnded => self.on_output_end(),
            Input::WriteStalled => self.fail_writes(),
        }
    }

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
                let ((), _nobody_waits) = self.step(|actor| actor.machine.drop_search(id));
            }
            Request::Quit { reply } => {
                let ((), written) = self.step(|actor| actor.machine.quit());
                let _ = reply.send((Ok(()), written));
            }
            Request::Kill { reply } => {
                let ((), written) = self.step(|actor| actor.machine.kill());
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
        if ended.is_some() && self.search.as_ref().map(|(current, _)| *current) == ended {
            self.search = None;
        }
        (result, written)
    }

    fn enqueue_write(
        &self,
        command: GuiCommand,
    ) -> Result<oneshot::Receiver<Result<(), EngineError>>, EngineError> {
        check_writable(&command)?;

        let (reply, rx) = oneshot::channel();
        if self.writer.send(WriteJob { command, reply }).is_err() {
            return Err(EngineError::NotInitialized(GONE.to_string()));
        }
        Ok(rx)
    }

    fn fail_writes(&mut self) {
        let ((), _nothing_written) = self.step(|actor| actor.machine.on_write_stalled());
        log::error!(
            target: LOGT,
            "write: stalled; refusing every later write on this process (→ F-26)"
        );
    }

    fn on_output_end(&mut self) {
        let ((), _nothing_written) = self.step(|actor| actor.machine.on_output_end());
        if self.machine.end() == Some(EngineEnd::Requested) {
            log::debug!(target: LOGT, "listen: engine output ended after the kill");
            return;
        }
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

fn start_reading(child: &EngineChild, actor: WeakUnboundedSender<Input>) -> bool {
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
        ReadEvent::Eof => false,
    })
}

struct Reading {
    actor: WeakUnboundedSender<Input>,
}

fn read_even_when_cut(raw: &str) -> bool {
    matches!(raw.split_whitespace().next(), Some("option" | "checkmate"))
}

fn is_unreadable(raw: &str) -> bool {
    matches!(
        raw.parse::<EngineCommand>(),
        Err(e) if !matches!(e, InvalidUsiMessageError::UnknownCommand(_))
    )
}

impl Reading {
    fn is_open(&self) -> bool {
        self.actor.upgrade().is_some()
    }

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

    async fn finish(&self, written: Written) -> Result<(), EngineError> {
        for reply in written.replies {
            let result = match reply?.await {
                Ok(result) => result,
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

    async fn wait_closed(&self) {
        let mut status = self.status.clone();
        let closed = async { status.wait_for(|status| status.end.is_some()).await.is_ok() };
        match tokio::time::timeout(CLOSED_SEEN_LIMIT, closed).await {
            Ok(_closed_or_gone) => {}
            Err(_) => log::warn!(
                target: LOGT,
                "the actor did not close within {CLOSED_SEEN_LIMIT:?} after an answer that implies it"
            ),
        }
    }

    async fn closed_reason(&self) -> EngineError {
        self.wait_closed().await;
        self.cannot_reach()
    }

    fn cannot_reach(&self) -> EngineError {
        closed_error(self.status.borrow().unreachable)
    }

    async fn with_recent_output(&self, mut error: EngineError) -> EngineError {
        let slot = match &mut error {
            EngineError::StartupFailed(detail) => &mut detail.last_output,
            EngineError::CommunicationFailed(detail) => &mut detail.last_output,
            _ => return error,
        };
        if slot.is_some() {
            return error;
        }
        let ended = self.status.borrow().end.is_some() || self.diagnostics.exit_now().is_some();
        if ended {
            self.diagnostics.settle_output(SETTLE_OUTPUT).await;
        }
        *slot = summarize_recent(&self.diagnostics.recent_lines());
        error
    }
}

impl UsiProtocol {
    /// プロセスにリクエストが届かない理由を、`EngineError::CommunicationFailed` で返す。
    pub(crate) fn cannot_reach(&self) -> EngineError {
        self.handle.cannot_reach()
    }

    /// エンジンの情報を返す。最初の呼び出しは `usi` を送って `usiok` を待つ。2回目からは、保持している値を返す。
    ///
    /// # エラー
    ///
    /// `timeout` までに `usiok` が返らない場合は、`EngineError::Timeout` ではなく、`StartupReason::NoUsiOk` の
    /// `EngineError::StartupFailed` を返す。`id name` がない応答は `StartupReason::NoIdName` を返す。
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

    /// `options` を順に `setoption` で送り、`isready` を送って、`readyok` を待つ。戻り値は、`readyok` までに
    /// エンジンが返した `info string` の文である。
    ///
    /// `isready` は、2回目からの呼び出しでも送る。`deadline` は全体の期限、`ready_limit` は `readyok` を待つ
    /// 時間の上限で、`None` は上限がないことを示す。値の件数と長さは検査しないので、呼び出し側が先に
    /// `setup::validate_options` で検査する。`setoption` で送れない名前の値は、送らないでログに出力する。
    ///
    /// # エラー
    ///
    /// 期限または上限を超えた場合は `EngineError::Timeout`、待っている間にアプリがプロセスを終了させた場合は
    /// `EngineError::Cancelled` を返す。エンジンが終了した場合は、直前の出力を含むエラーを返す。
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
        name: &str,
        value: &str,
        limit: Duration,
    ) -> Result<Option<Vec<String>>, EngineError> {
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
        match answered {
            Ok(answer) => Ok(answer),
            Err(e) => Err(self.handle.with_recent_output(e).await),
        }
    }

    /// `usinewgame` を送る。`prepare` の後に呼び出す。
    ///
    /// # エラー
    ///
    /// `readyok` の前と、探索の実行中は `EngineError::InvalidState` を返す。
    pub async fn new_game(&self) -> Result<(), EngineError> {
        let ((), written) = self.handle.ask(|reply| Request::NewGame { reply }).await?;
        self.handle.finish(written).await
    }

    /// `gameover` を送る。
    ///
    /// # エラー
    ///
    /// 探索の実行中と、`stop` の `bestmove` を待っている間は、`EngineError::InvalidState` を返す。USI が、
    /// 探索中の `gameover` を認めていないためである。
    pub async fn game_over(&self, result: GameResult) -> Result<(), EngineError> {
        let ((), written) = self
            .handle
            .ask(|reply| Request::GameOver { result, reply })
            .await?;
        self.handle.finish(written).await
    }

    /// エンジンの直前の出力の要約を、待たないで返す。終了したエンジンの出力は `EngineEndWatch::final_output` で
    /// 取得する。
    pub fn recent_output(&self) -> Option<String> {
        summarize_recent(&self.handle.diagnostics.recent_lines())
    }

    /// プロセスが終了していないで、探索も実行していない場合に真を返す。`stop` の `bestmove` を待っている間は
    /// 偽を返す。
    pub fn is_idle(&self) -> bool {
        let status = self.handle.status.borrow();
        status.end.is_none() && !status.searching
    }

    pub fn end_watch(&self) -> EngineEndWatch {
        EngineEndWatch {
            diagnostics: self.handle.diagnostics.clone(),
            status: self.handle.status.clone(),
        }
    }
}

impl EngineShutdown {
    pub fn same_process(&self, other: &EngineShutdown) -> bool {
        self.handle.inputs.same_channel(&other.handle.inputs)
    }

    /// `quit` を送る。書き込みの失敗は返さない。プロセスの終了は待たない。
    ///
    /// この後にプロセスが終了した場合の理由は `EngineEnd::Requested` になる。
    pub async fn quit(&self) {
        log::debug!(target: LOGT, "quit: sending");
        if let Ok(((), written)) = self.handle.ask(|reply| Request::Quit { reply }).await {
            let _ = self.handle.finish(written).await;
        }
    }

    /// プロセスが自分で終了することを `limit` まで待って、終了した場合に真を返す。
    pub async fn wait_exit(&self, limit: Duration) -> bool {
        matches!(
            self.handle.diagnostics.wait_exit(limit).await,
            Waited::Ended(_)
        )
    }

    /// `quit` を送らないで、プロセスを終了させて、終了を `KILL_TIMEOUT` まで待つ。
    ///
    /// 書き込みが停滞していても、終了させる。待っている手順は、アプリが終了させたことを示すエラーを受け取る。
    /// 上限の時間までに終了しない場合は、エラーのログを出力して返る。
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

#[cfg(test)]
impl UsiProtocol {
    pub(crate) async fn kill_engine(&self) {
        EngineShutdown {
            handle: self.handle.clone(),
        }
        .kill_engine()
        .await
    }

    async fn write(&self, command: GuiCommand) -> Result<(), EngineError> {
        let ((), written) = self
            .handle
            .ask(|reply| Request::Write { command, reply })
            .await?;
        self.handle.finish(written).await
    }

    fn diagnostics(&self) -> ChildDiagnostics {
        self.handle.diagnostics.clone()
    }
}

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

/// 期限までの残りの時間を返す。
///
/// # エラー
///
/// 期限を過ぎている場合に、`TIMED_OUT` で開始する文の `EngineError::Timeout` を返す。`what` は、期限の前に
/// 完了しなかった処理の名前で、エラーの文に含める。
pub fn remaining(deadline: std::time::Instant, what: &str) -> Result<Duration, EngineError> {
    let left = deadline.saturating_duration_since(std::time::Instant::now());
    if left.is_zero() {
        return Err(EngineError::Timeout(format!("{TIMED_OUT} before {what}")));
    }
    Ok(left)
}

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

const RECENT_IN_REASON: usize = 3;

#[cfg(all(test, unix))]
pub(crate) mod script {
    use super::{attach, UsiProtocol};
    use crate::engine::child::script::spawn_script;
    use std::path::Path;

    pub(crate) async fn spawn_protocol(dir: &Path, body: &str) -> UsiProtocol {
        attach(spawn_script(dir, body).await).0
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use machine::HIRATE;

    #[test]
    fn the_queue_refuses_what_would_break_the_line() {
        let mut readable_positions = 0;
        for code in 0u32..=0x7F {
            let ch = char::from_u32(code).expect("ASCII は必ず char になる");
            let poisoned = format!("7g7f{ch}7c7d");
            let should_refuse = contains_usi_breaking_char(&poisoned);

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

    #[cfg(unix)]
    mod with_a_process {
        use super::*;
        use crate::engine::child::script::spawn_script;
        use std::path::Path;

        async fn protocol_for(dir: &Path, body: &str) -> UsiProtocol {
            attach(spawn_script(dir, body).await).0
        }

        const LOGS_AND_ANSWERS: &str = r#"while read line; do
  echo "$line" >> log
  case "$line" in
    usi) printf 'id name Logs\nusiok\n' ;;
    isready) echo readyok ;;
  esac
done"#;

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

        #[tokio::test]
        async fn a_stuck_write_does_not_block_the_kill() {
            let dir = test_support::dir::temp_dir("protocol-stuck-kill");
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

        #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
        async fn a_stalled_write_is_seen_as_stalled_as_soon_as_it_returns() {
            let dir = test_support::dir::temp_dir("protocol-stalled-seen");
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

        #[tokio::test]
        async fn dropping_the_protocol_while_waiting_for_readyok_ends_the_process() {
            let dir = test_support::dir::temp_dir("protocol-drop-waiting");
            let protocol = protocol_for(&dir, "printf 'id name Drop\\nusiok\\n'; exec cat").await;
            protocol
                .identify(Duration::from_secs(10))
                .await
                .expect("読み取りまで始まる");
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

        #[tokio::test]
        async fn a_late_answer_does_not_keep_a_dropped_engine_alive() {
            let dir = test_support::dir::temp_dir("protocol-drop-late");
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
    #[cfg(unix)]
    mod baseline {
        use super::*;
        use crate::engine::child::script::spawn_script;
        use std::time::Instant;

        const INFO_LINES: usize = 2000;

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
