//! エンジンの子プロセスの起動、標準入出力、終了と、起動した全部のプロセスの記録。プロセスの所有、行の分割、
//! プロセスグループの終了の方法、アプリの終了と起動が重なった場合の順序を隠蔽する。USI の行の内容は判定しない。

use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::process::{ExitStatus, Stdio};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use tokio::io::{AsyncBufRead, AsyncBufReadExt, AsyncRead, BufReader};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

use super::error::{EngineError, TIMED_OUT};
use super::logging::{shown, with_cause, MAX_SUMMARY_LEN};

const LOGT: &str = "obs_shogi::engine::process";

/// 実行ファイルのパスの解決と、プロセスの起動の上限の時間。`usiok` を待つ時間は含まない
pub const SPAWN_TIMEOUT: Duration = Duration::from_secs(10);

/// 強制終了の後に、プロセスの終了を待つ時間の上限。超えた場合も、終了の監視は継続する
pub const KILL_TIMEOUT: Duration = Duration::from_secs(2);

const QUIT_GRACE: Duration = Duration::from_millis(300);

const SETTLE_OUTPUT: Duration = Duration::from_millis(200);

const MAX_LINE: usize = 1024 * 1024;

const RECENT_LINES: usize = 32;

const RECENT_LINE_CHARS: usize = 512;

const LINES_IN_SUMMARY: usize = 3;

const MAX_PATH_IN_LOG: usize = 256;

/// プロセスを終了させる方法。後の値を依頼した後に、前の値に戻らない
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Ending {
    /// `quit` を送って、短い時間だけ自分での終了を待ってから、強制終了する
    Quit,
    /// `quit` を送らないで、強制終了する。`stop` に応答しないエンジンに使用する
    Kill,
}

/// 起動中と起動済みの全部のプロセスの記録。アプリに1つだけ作成する
#[derive(Debug, Default)]
pub struct Processes {
    records: Arc<Records>,
}

#[derive(Debug, Default)]
struct Records {
    list: Mutex<List>,
    starting: watch::Sender<usize>,
}

#[derive(Debug, Default)]
struct List {
    closing: bool,
    last_id: u64,
    running: HashMap<u64, Killer>,
}

impl Processes {
    pub fn new() -> Self {
        Self::default()
    }

    /// `program` を引数なしで起動する。`work_dir` が `None` の場合は、リンクを解決した実行ファイルのフォルダを、
    /// 作業フォルダにする。
    ///
    /// 取り消した後、または `limit` を超えた後に起動したプロセスは、終了させる。
    ///
    /// # エラー
    ///
    /// - `EngineError::StartupFailed`: `program` が存在するファイルではない、`work_dir` が存在するフォルダではない、
    ///   OS が起動できない
    /// - `EngineError::Timeout`: `limit` までに起動しない
    /// - `EngineError::Cancelled`: `cancel` で取り消した、または `end_all` を呼び出した後である
    pub async fn start(
        &self,
        program: &str,
        work_dir: Option<&str>,
        limit: Duration,
        cancel: &CancellationToken,
    ) -> Result<(Process, Pipes), EngineError> {
        let cancelled =
            || EngineError::Cancelled("the engine was stopped while starting".to_string());
        if cancel.is_cancelled() {
            return Err(cancelled());
        }
        let starting = Starting::begin(&self.records);
        let (program, work_dir) = (program.to_string(), work_dir.map(str::to_string));
        let launched =
            tokio::task::spawn_blocking(move || starting.launch(&program, work_dir.as_deref()));
        let launched = tokio::select! {
            biased;
            _ = cancel.cancelled() => return Err(cancelled()),
            launched = tokio::time::timeout(limit, launched) => launched,
        };
        match launched {
            Ok(Ok(started)) => started,
            Ok(Err(e)) => Err(EngineError::startup(format!(
                "failed to run the spawn task: {e}"
            ))),
            Err(_) => {
                log::error!(target: LOGT, "start: timed out before the process started");
                Err(EngineError::Timeout(format!(
                    "{TIMED_OUT} before the process started; check the path and the volume"
                )))
            }
        }
    }

    /// 全部のプロセスを終了させて、以後の起動を拒否する。OS が起動の処理をしているプロセスの完了も待つ。
    ///
    /// OS の処理が完了しない場合は返らないので、呼び出し側が、待つ時間を制限する。
    pub async fn end_all(&self) {
        let running = {
            let mut list = lock(&self.records.list);
            list.closing = true;
            list.running.clone()
        };
        let late = async {
            let mut starting = self.records.starting.subscribe();
            let _ = starting.wait_for(|starting| *starting == 0).await;
            let mut late = lock(&self.records.list).running.clone();
            late.retain(|id, _| !running.contains_key(id));
            end_each(late.into_values(), Ending::Kill).await;
        };
        tokio::join!(end_each(running.values().cloned(), Ending::Quit), late);
    }

    #[cfg(test)]
    pub fn count(&self) -> usize {
        lock(&self.records.list).running.len()
    }
}

/// 複数のプロセスを、並行して終了させる。
pub async fn end_each(killers: impl IntoIterator<Item = Killer>, how: Ending) {
    let mut ending = tokio::task::JoinSet::new();
    for killer in killers {
        ending.spawn(async move { killer.end(how).await });
    }
    while ending.join_next().await.is_some() {}
}

/// OS の起動の処理の開始から完了までの間、`Records::starting` に1つ数える
struct Starting {
    records: Arc<Records>,
}

impl Starting {
    fn begin(records: &Arc<Records>) -> Self {
        records.starting.send_modify(|starting| *starting += 1);
        Self {
            records: Arc::clone(records),
        }
    }

    fn launch(
        self,
        program: &str,
        work_dir: Option<&str>,
    ) -> Result<(Process, Pipes), EngineError> {
        let (program, work_dir) = resolve(program, work_dir)?;
        log::info!(target: LOGT, "{}", start_line(&program));
        if lock(&self.records.list).closing {
            return Err(closing());
        }
        let child = engine_command(&program, &work_dir).spawn().map_err(|e| {
            let why = with_cause(&e);
            log::error!(target: LOGT, "start: failed: {why}");
            EngineError::startup(format!("Failed to spawn engine: {why}"))
        })?;
        let (process, pipes) = Process::watch(child, &self.records)?;
        if lock(&self.records.list).closing {
            return Err(closing());
        }
        Ok((process, pipes))
    }
}

impl Drop for Starting {
    fn drop(&mut self) {
        self.records.starting.send_modify(|starting| *starting -= 1);
    }
}

fn closing() -> EngineError {
    EngineError::Cancelled("the application is ending every engine".to_string())
}

fn resolve(program: &str, work_dir: Option<&str>) -> Result<(PathBuf, PathBuf), EngineError> {
    let resolved = |what: &str, path: &str| {
        std::fs::canonicalize(path)
            .map_err(|e| EngineError::startup(format!("{what} is not a valid existing path: {e}")))
    };
    let program = resolved("engine_path", program)?;
    if !program.is_file() {
        return Err(EngineError::startup(
            "engine_path must point to an existing file",
        ));
    }
    let work_dir = match work_dir {
        Some(dir) => resolved("work_dir", dir)?,
        None => program.parent().unwrap_or(Path::new(".")).to_path_buf(),
    };
    if !work_dir.is_dir() {
        return Err(EngineError::startup(
            "work_dir must point to an existing directory",
        ));
    }
    Ok((program, work_dir))
}

fn start_line(program: &Path) -> String {
    format!(
        "start: path='{}'",
        shown(&program.to_string_lossy(), MAX_PATH_IN_LOG)
    )
}

fn engine_command(program: &Path, work_dir: &Path) -> Command {
    let mut command = Command::new(program);
    command
        .current_dir(work_dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(unix)]
    command.process_group(0);
    // Windows は、コンソールを保持しないプロセスがコンソールのプログラムを起動すると、新しいコンソールの
    // ウィンドウを表示する。
    #[cfg(windows)]
    command.creation_flags(CREATE_NO_WINDOW);
    command
}

// <https://learn.microsoft.com/windows/win32/procthread/process-creation-flags>
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// 1つの子プロセスの所有者。複製できない。ドロップすると、プロセスグループの全部のプロセスを強制終了する
#[derive(Debug)]
pub struct Process {
    shared: Arc<Shared>,
}

/// プロセスの標準入力。書き込みは `usi` が実行する
pub type Stdin = ChildStdin;

/// 子プロセスの標準入力と標準出力
#[derive(Debug)]
pub struct Pipes {
    pub stdin: Stdin,
    pub stdout: OutputLines,
}

#[derive(Debug)]
struct Shared {
    ending: watch::Sender<Option<Ending>>,
    life: watch::Sender<Life>,
    stderr_done: watch::Sender<bool>,
    recent: Mutex<VecDeque<(Source, String)>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Life {
    Running,
    /// `None` は、OS から終了の状態を取得できなかったことを示す
    Exited(Option<ExitStatus>),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Source {
    Stdout,
    Stderr,
}

impl Process {
    fn watch(mut child: Child, records: &Arc<Records>) -> Result<(Self, Pipes), EngineError> {
        let (Some(stdin), Some(stdout), Some(stderr)) =
            (child.stdin.take(), child.stdout.take(), child.stderr.take())
        else {
            return Err(EngineError::startup("the engine has no standard streams"));
        };
        let shared = Arc::new(Shared {
            ending: watch::Sender::new(None),
            life: watch::Sender::new(Life::Running),
            stderr_done: watch::Sender::new(false),
            recent: Mutex::new(VecDeque::with_capacity(RECENT_LINES)),
        });
        let id = {
            let mut list = lock(&records.list);
            list.last_id += 1;
            let id = list.last_id;
            list.running.insert(id, Killer(Arc::clone(&shared)));
            id
        };
        tokio::spawn(read_stderr(stderr, Arc::clone(&shared)));
        tokio::spawn(watch_over(
            child,
            Arc::clone(&shared),
            Arc::clone(records),
            id,
        ));
        let stdout = OutputLines {
            reader: BufReader::new(stdout),
            shared: Arc::clone(&shared),
        };
        Ok((Self { shared }, Pipes { stdin, stdout }))
    }

    pub fn killer(&self) -> Killer {
        Killer(Arc::clone(&self.shared))
    }

    pub fn diagnostics(&self) -> Diagnostics {
        Diagnostics(Arc::clone(&self.shared))
    }

    /// 終了の依頼を受信する値を返す。
    pub fn ending(&self) -> watch::Receiver<Option<Ending>> {
        self.shared.ending.subscribe()
    }
}

impl Drop for Process {
    fn drop(&mut self) {
        self.shared.request(Ending::Kill);
    }
}

async fn watch_over(mut child: Child, shared: Arc<Shared>, records: Arc<Records>, id: u64) {
    let group = child.id();
    let killed = async {
        let mut ending = shared.ending.subscribe();
        let _ = ending
            .wait_for(|ending| *ending == Some(Ending::Kill))
            .await;
    };
    let waited = tokio::select! {
        waited = child.wait() => waited,
        () = killed => {
            signal_group(group);
            if let Err(e) = child.start_kill() {
                log::warn!(target: LOGT, "kill: could not signal the process: {e}");
            }
            child.wait().await
        }
    };
    if let Err(e) = &waited {
        log::warn!(target: LOGT, "wait: failed: {e}");
    }
    shared.life.send_replace(Life::Exited(waited.ok()));
    lock(&records.list).running.remove(&id);
}

#[cfg(unix)]
fn signal_group(pid: Option<u32>) {
    let group = pid
        .and_then(|pid| i32::try_from(pid).ok())
        .and_then(rustix::process::Pid::from_raw);
    let Some(group) = group else {
        return;
    };
    if let Err(e) = rustix::process::kill_process_group(group, rustix::process::Signal::KILL) {
        log::debug!(target: LOGT, "kill: could not signal the process group: {e}");
    }
}

#[cfg(not(unix))]
fn signal_group(_pid: Option<u32>) {}

impl Shared {
    fn request(&self, how: Ending) {
        self.ending.send_if_modified(|ending| {
            let raised = *ending < Some(how);
            if raised {
                *ending = Some(how);
            }
            raised
        });
    }

    async fn wait_exit(&self, limit: Duration) -> Life {
        let mut life = self.life.subscribe();
        let exited = life.wait_for(|life| *life != Life::Running);
        let waited = tokio::time::timeout(limit, exited).await;
        waited.map_or(Life::Running, |life| {
            life.map_or(Life::Running, |life| *life)
        })
    }

    fn remember(&self, source: Source, line: &str) {
        let mut recent = lock(&self.recent);
        if recent.len() == RECENT_LINES {
            recent.pop_front();
        }
        recent.push_back((source, line.chars().take(RECENT_LINE_CHARS).collect()));
    }
}

/// 1つのプロセスの終了だけを実行できる値。プロセスを所有しない
#[derive(Debug, Clone)]
pub struct Killer(Arc<Shared>);

impl Killer {
    /// プロセスを終了させて、終了を待つ。待つ時間は、`Ending::Quit` では自分での終了を待つ時間と
    /// `KILL_TIMEOUT` の合計まで、`Ending::Kill` では `KILL_TIMEOUT` までである。
    ///
    /// 標準入力への書き込みが停滞していても、終了させる。終了していないプロセスが残った場合は、エラーのログを
    /// 出力して返る。途中で future をドロップしても、終了の依頼は取り消されない。
    pub async fn end(&self, how: Ending) {
        self.0.request(how);
        if how == Ending::Quit && self.0.wait_exit(QUIT_GRACE).await == Life::Running {
            log::debug!(target: LOGT, "end: no exit within {QUIT_GRACE:?} after quit");
            self.request_kill();
        }
        match self.0.wait_exit(KILL_TIMEOUT).await {
            Life::Exited(status) => log::info!(target: LOGT, "end: done status={status:?}"),
            Life::Running => log::error!(
                target: LOGT,
                "end: the process did not end within {KILL_TIMEOUT:?}; it may be left running"
            ),
        }
    }

    /// 強制終了を依頼して、終了を待たないで返る。
    pub fn request_kill(&self) {
        self.0.request(Ending::Kill);
    }
}

/// 1つのプロセスの終了の状態と、直前の出力を読み取る値。プロセスを所有しない
#[derive(Debug, Clone)]
pub struct Diagnostics(Arc<Shared>);

impl Diagnostics {
    pub fn has_exited(&self) -> bool {
        *self.0.life.borrow() != Life::Running
    }

    /// 直前の出力の要約を、待たないで返す。最大3行で、標準エラー出力の行を優先して、出力の順に並べる。
    pub fn recent_output(&self) -> Option<String> {
        let recent = lock(&self.0.recent);
        let latest = |wanted: Source| {
            (0..recent.len())
                .rev()
                .filter(|&at| recent[at].0 == wanted)
                .collect::<Vec<_>>()
        };
        let mut picked = latest(Source::Stderr);
        picked.extend(latest(Source::Stdout));
        picked.truncate(LINES_IN_SUMMARY);
        picked.sort_unstable();
        let lines: Vec<String> = picked
            .into_iter()
            .map(|at| match &recent[at] {
                (Source::Stdout, text) => shown(text, MAX_SUMMARY_LEN),
                (Source::Stderr, text) => format!("stderr: {}", shown(text, MAX_SUMMARY_LEN)),
            })
            .collect();
        (!lines.is_empty()).then(|| lines.join(" / "))
    }

    /// 出力が終了したプロセスの、直前の出力の要約を返す。標準エラー出力の読み取りの完了を、短い時間だけ待つ。
    pub async fn final_output(&self) -> Option<String> {
        self.settle_stderr(SETTLE_OUTPUT).await;
        self.recent_output()
    }

    async fn settle_stderr(&self, limit: Duration) {
        let mut done = self.0.stderr_done.subscribe();
        let closed = tokio::time::timeout(limit, done.wait_for(|done| *done)).await;
        if let Err(_elapsed) = closed {
            log::debug!(target: LOGT, "output: stderr did not close within {limit:?}");
        }
    }

    /// 標準出力が終了したことを示すログの文を返す。終了の状態と、直前の出力を含む。
    pub async fn output_ended_line(&self) -> String {
        let (last, life) = tokio::join!(self.final_output(), self.0.wait_exit(SETTLE_OUTPUT));
        format!("output ended: {life:?} last={}", last.unwrap_or_default())
    }
}

/// 標準出力の行の読み取り
#[derive(Debug)]
pub struct OutputLines {
    reader: BufReader<ChildStdout>,
    shared: Arc<Shared>,
}

/// 行末の `\r` と `\n` を含まない1行。`cut` は、長さの上限を超えた部分を削除したことを示す
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Line {
    pub text: String,
    pub cut: bool,
}

impl OutputLines {
    /// 次の行を待って返す。空白だけの行は返さない。標準出力が終了した場合と、読み取りに失敗した場合は、`None` を
    /// 返す。
    pub async fn next(&mut self) -> Option<Line> {
        let line = next_line(&mut self.reader).await?;
        self.shared.remember(Source::Stdout, &line.text);
        Some(line)
    }
}

async fn read_stderr(stderr: impl AsyncRead + Unpin, shared: Arc<Shared>) {
    let mut reader = BufReader::new(stderr);
    while let Some(line) = next_line(&mut reader).await {
        shared.remember(Source::Stderr, &line.text);
    }
    shared.stderr_done.send_replace(true);
}

async fn next_line(reader: &mut (impl AsyncBufRead + Unpin)) -> Option<Line> {
    loop {
        let (bytes, cut) = read_bounded(reader, MAX_LINE).await.ok()??;
        let text = String::from_utf8_lossy(&bytes);
        let text = text.trim_end_matches(['\r', '\n']);
        if !text.trim().is_empty() {
            let text = text.to_string();
            return Some(Line { text, cut });
        }
    }
}

async fn read_bounded(
    reader: &mut (impl AsyncBufRead + Unpin),
    max: usize,
) -> std::io::Result<Option<(Vec<u8>, bool)>> {
    let (mut line, mut cut, mut read_any) = (Vec::new(), false, false);
    loop {
        let available = reader.fill_buf().await?;
        if available.is_empty() {
            return Ok(read_any.then_some((line, cut)));
        }
        read_any = true;
        let newline = available.iter().position(|b| *b == b'\n');
        let content = &available[..newline.unwrap_or(available.len())];
        let kept = content.len().min(max - line.len());
        cut |= kept < content.len();
        line.extend_from_slice(&content[..kept]);
        let used = content.len() + usize::from(newline.is_some());
        reader.consume(used);
        if newline.is_some() {
            return Ok(Some((line, cut)));
        }
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

#[cfg(unix)]
#[cfg(test)]
pub mod script {
    //! `sh` で動作する、テスト用のエンジンの作成。

    use std::os::unix::fs::PermissionsExt;
    use std::path::{Path, PathBuf};

    use super::*;

    /// `body` を実行する `sh` のスクリプトを作成して、起動できる状態になってからパスを返す。
    pub async fn place_script(dir: &Path, name: &str, body: &str) -> PathBuf {
        let path = dir.join(name);
        std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).expect("書けない");
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).expect("権限");
        // 書き込んだ直後のファイルは、並行するテストの fork が開いている間、起動できない（`ETXTBSY`）。
        for _ in 0..100 {
            match engine_command(&path, dir).spawn() {
                Err(e) if e.kind() == std::io::ErrorKind::ExecutableFileBusy => {
                    tokio::time::sleep(Duration::from_millis(10)).await;
                }
                Err(e) => panic!("起動できない: {e}"),
                Ok(mut child) => {
                    signal_group(child.id());
                    child.wait().await.expect("終了を待てない");
                    return path;
                }
            }
        }
        panic!("起動できる状態にならない: {}", path.display());
    }

    /// `body` を実行するプロセスを起動する。
    pub async fn start_script(processes: &Processes, dir: &Path, body: &str) -> (Process, Pipes) {
        let path = place_script(dir, "engine.sh", body).await;
        let program = path.to_str().expect("パス");
        processes
            .start(program, None, SPAWN_TIMEOUT, &CancellationToken::new())
            .await
            .expect("起動できない")
    }

    /// 受信した行を `<フォルダ>/sent.log` に記録する、USI エンジンのスクリプトを返す。
    ///
    /// `cases` は、受信した行（`$line`）ごとの応答を定義する `case` の分岐で、下の分岐より先に使用する。
    pub fn usi_body(cases: &str) -> String {
        format!(
            r#"cd "$(dirname "$0")"
while IFS= read -r line; do
  printf '%s\n' "$line" >> sent.log
  case "$line" in
    {cases}
    usi) echo 'id name T'; echo usiok;;
    isready) echo readyok;;
    go*) echo 'info depth 1';;
    stop) echo 'bestmove 7g7f';;
    quit) exit 0;;
  esac
done"#
        )
    }

    /// `usi_body` のエンジンが受信した行を返す。
    pub fn sent_lines(dir: &Path) -> Vec<String> {
        std::fs::read_to_string(dir.join("sent.log"))
            .unwrap_or_default()
            .lines()
            .map(str::to_string)
            .collect()
    }

    /// プロセスが存在するかどうかを返す。
    pub fn is_alive(pid: &str) -> bool {
        std::process::Command::new("kill")
            .args(["-0", pid.trim()])
            .stderr(Stdio::null())
            .status()
            .is_ok_and(|status| status.success())
    }
}

#[cfg(unix)]
#[cfg(test)]
mod tests {
    use std::os::unix::fs::PermissionsExt;
    use std::time::Instant;

    use test_support::dir::temp_dir;
    use tokio::io::AsyncWriteExt;

    use super::script::{is_alive, place_script, start_script};
    use super::*;

    const LONG: Duration = Duration::from_secs(10);

    async fn refusal(program: &str, work_dir: Option<&str>) -> String {
        Processes::new()
            .start(program, work_dir, LONG, &CancellationToken::new())
            .await
            .expect_err("起動した")
            .to_string()
    }

    async fn all_lines(output: &mut OutputLines) -> Vec<String> {
        let mut lines = Vec::new();
        while let Some(line) = output.next().await {
            lines.push(line.text);
        }
        lines
    }

    async fn pid(output: &mut OutputLines) -> String {
        output.next().await.expect("PID の行").text
    }

    async fn until(what: &str, done: impl Fn() -> bool) {
        let started = Instant::now();
        while !done() {
            assert!(started.elapsed() < LONG, "{what}");
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }

    #[tokio::test]
    async fn a_path_that_cannot_be_started_is_refused_with_its_reason() {
        let dir = temp_dir("process-refused");
        let file = dir.join("engine");
        std::fs::write(&file, "#!/bin/sh\n").expect("書けない");
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o644)).expect("権限");
        let (file, dir_text) = (file.to_str().expect("パス"), dir.to_str().expect("パス"));

        let start = "Engine startup failed: ";
        let missing = refusal("/nonexistent/engine", None).await;
        assert!(missing.starts_with(&format!(
            "{start}engine_path is not a valid existing path: "
        )));
        assert_eq!(
            refusal(dir_text, None).await,
            format!("{start}engine_path must point to an existing file")
        );
        let work_dir = refusal("/bin/cat", Some("/nonexistent/dir")).await;
        assert!(work_dir.starts_with(&format!("{start}work_dir is not a valid existing path: ")));
        assert_eq!(
            refusal("/bin/cat", Some("/bin/cat")).await,
            format!("{start}work_dir must point to an existing directory")
        );
        let denied = refusal(file, None).await;
        assert!(denied.starts_with(&format!("{start}Failed to spawn engine: ")));
        assert!(denied.contains("os error"), "{denied}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn the_default_work_dir_is_the_folder_of_the_resolved_program() {
        let dir = temp_dir("process-cwd");
        let real = dir.join("real");
        std::fs::create_dir(&real).expect("作れない");
        let program = place_script(&real, "engine.sh", "pwd -P").await;
        let link = dir.join("link");
        std::os::unix::fs::symlink(&program, &link).expect("リンク");
        let (_process, mut pipes) = Processes::new()
            .start(
                link.to_str().expect("パス"),
                None,
                LONG,
                &CancellationToken::new(),
            )
            .await
            .expect("起動できない");
        let expected = std::fs::canonicalize(&real).expect("解決できない");
        assert_eq!(
            all_lines(&mut pipes.stdout).await,
            [expected.to_string_lossy()]
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn output_is_read_past_lines_that_are_not_text() {
        let dir = temp_dir("process-lines");
        let body = r"printf 'a\r\n\n  \nb \377\n'; printf 'c'; sleep 0.05; printf 'd'";
        let (_process, mut pipes) = start_script(&Processes::new(), &dir, body).await;
        assert_eq!(
            all_lines(&mut pipes.stdout).await,
            ["a", "b \u{fffd}", "cd"]
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn a_long_line_is_cut_and_the_rest_does_not_reach_the_next() {
        let mut input = BufReader::with_capacity(3, &b"abcdefgh\nabcd\nxy"[..]);
        let mut read = Vec::new();
        while let Some((line, cut)) = read_bounded(&mut input, 4).await.expect("読める") {
            read.push((String::from_utf8(line).expect("文字列"), cut));
        }
        let expected = [("abcd", true), ("abcd", false), ("xy", false)];
        assert_eq!(read, expected.map(|(line, cut)| (line.to_string(), cut)));
        assert_eq!(MAX_LINE, 1_048_576);
    }

    #[tokio::test]
    async fn the_summary_prefers_stderr_and_keeps_the_order() {
        let dir = temp_dir("process-summary");
        for (body, expected) in [
            (
                "echo boom >&2; sleep 0.1; echo a; echo b; echo c",
                Some("stderr: boom / b / c"),
            ),
            (
                "echo x; for i in 1 2 3 4; do echo $i >&2; done",
                Some("stderr: 2 / stderr: 3 / stderr: 4"),
            ),
            ("for i in a b c d; do echo $i; done", Some("b / c / d")),
            ("exec >&-; sleep 0.05; echo late >&2", Some("stderr: late")),
            ("true", None),
        ] {
            let (process, mut pipes) = start_script(&Processes::new(), &dir, body).await;
            all_lines(&mut pipes.stdout).await;
            let output = process.diagnostics().final_output().await;
            assert_eq!(output.as_deref(), expected, "{body}");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn only_the_newest_output_is_kept() {
        let dir = temp_dir("process-recent");
        let body =
            "echo boom >&2; sleep 0.1; i=0; while [ $i -lt 32 ]; do echo $i; i=$((i+1)); done";
        let (process, mut pipes) = start_script(&Processes::new(), &dir, body).await;
        all_lines(&mut pipes.stdout).await;
        let diagnostics = process.diagnostics();
        assert_eq!(
            diagnostics.final_output().await.as_deref(),
            Some("29 / 30 / 31")
        );
        diagnostics.0.remember(Source::Stdout, &"長".repeat(600));
        let last = lock(&diagnostics.0.recent).back().cloned().expect("行");
        assert_eq!(last.1.chars().count(), RECENT_LINE_CHARS);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn the_line_after_the_output_ends_has_the_exit_status() {
        let dir = temp_dir("process-ended-line");
        let (process, mut pipes) =
            start_script(&Processes::new(), &dir, "echo e >&2; exit 3").await;
        all_lines(&mut pipes.stdout).await;
        let line = process.diagnostics().output_ended_line().await;
        assert!(line.contains("Exited(Some(ExitStatus("), "{line}");
        assert!(line.ends_with("last=stderr: e"), "{line}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn the_output_ends_when_stdout_closes_while_the_process_runs() {
        let dir = temp_dir("process-stdout-closed");
        let (process, mut pipes) =
            start_script(&Processes::new(), &dir, "echo a; exec >&-; sleep 30").await;
        let lines = tokio::time::timeout(LONG, all_lines(&mut pipes.stdout)).await;
        assert_eq!(lines.expect("終了しない"), ["a"]);
        assert!(!process.diagnostics().has_exited());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn every_way_of_ending_leaves_no_process() {
        let dir = temp_dir("process-ending");
        // 子プロセスは、`TERM` を無視する。
        let body = "trap '' TERM; (trap '' TERM; while :; do sleep 1; done) & echo $! ; echo $$; \
                    while :; do sleep 1; done";
        for way in ["quit", "kill", "drop", "all"] {
            let processes = Processes::new();
            let (process, mut pipes) = start_script(&processes, &dir, body).await;
            let (child, own) = (pid(&mut pipes.stdout).await, pid(&mut pipes.stdout).await);
            assert_eq!(processes.count(), 1);
            let mut process = Some(process);
            let started = Instant::now();
            match way {
                "quit" => {
                    process
                        .as_ref()
                        .expect("所有")
                        .killer()
                        .end(Ending::Quit)
                        .await
                }
                "kill" => {
                    process
                        .as_ref()
                        .expect("所有")
                        .killer()
                        .end(Ending::Kill)
                        .await
                }
                "drop" => process = None,
                _ => processes.end_all().await,
            }
            if way != "drop" {
                assert!(started.elapsed() < KILL_TIMEOUT, "{way}");
                assert!(!is_alive(&own), "{way}: 返った時点で残っている");
            }
            until(way, || !is_alive(&own) && !is_alive(&child)).await;
            until(way, || processes.count() == 0).await;
            drop(process);
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn a_process_that_exits_on_its_own_is_not_waited_for() {
        let dir = temp_dir("process-exits");
        let body = "read line; sleep 0.05; : > done";
        let (process, pipes) = start_script(&Processes::new(), &dir, body).await;
        let started = Instant::now();
        drop(pipes.stdin);
        process.killer().end(Ending::Quit).await;
        assert!(started.elapsed() < QUIT_GRACE, "{:?}", started.elapsed());
        assert!(dir.join("done").exists(), "自分で終了する前に強制終了した");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn several_processes_end_together() {
        let dir = temp_dir("process-together");
        let path = place_script(&dir, "engine.sh", "while :; do sleep 1; done").await;
        let processes = Processes::new();
        let mut started = Vec::new();
        for _ in 0..3 {
            started.push(
                processes
                    .start(
                        path.to_str().expect("パス"),
                        None,
                        LONG,
                        &CancellationToken::new(),
                    )
                    .await
                    .expect("起動できない"),
            );
        }
        assert_eq!(processes.count(), 3);
        let ending = Instant::now();
        processes.end_all().await;
        assert!(ending.elapsed() < 2 * QUIT_GRACE, "{:?}", ending.elapsed());
        assert_eq!(processes.count(), 0);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn a_stuck_write_does_not_delay_the_kill() {
        let dir = temp_dir("process-stuck-write");
        let (process, mut pipes) = start_script(&Processes::new(), &dir, "sleep 30").await;
        let writing =
            tokio::spawn(async move { pipes.stdin.write_all(&vec![b'a'; 4 << 20]).await });
        tokio::time::sleep(Duration::from_millis(100)).await;
        assert!(!writing.is_finished());
        process.killer().end(Ending::Kill).await;
        assert!(process.diagnostics().has_exited());
        assert!(writing.await.expect("タスク").is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn nothing_starts_after_every_process_was_ended() {
        let processes = Processes::new();
        processes.end_all().await;
        let refused = processes
            .start("/bin/cat", None, LONG, &CancellationToken::new())
            .await;
        assert!(matches!(refused, Err(EngineError::Cancelled(_))));
        assert_eq!(processes.count(), 0);
    }

    #[tokio::test]
    async fn ending_every_process_waits_for_the_ones_the_os_is_starting() {
        let dir = temp_dir("process-late");
        let path = place_script(&dir, "engine.sh", "sleep 30").await;
        let processes = Processes::new();
        let starting = Starting::begin(&processes.records);
        let mut ending = std::pin::pin!(processes.end_all());
        let early = tokio::time::timeout(Duration::from_millis(100), &mut ending).await;
        early.expect_err("起動の完了を待っていない");

        // OS が、`closing` の確認の直後に起動した場合を再現する。
        let child = engine_command(&path, &dir).spawn().expect("起動できない");
        let late = Process::watch(child, &processes.records).expect("起動できない");
        drop(starting);
        tokio::time::timeout(LONG, ending).await.expect("返らない");
        assert!(late.0.diagnostics().has_exited());
        assert_eq!(processes.count(), 0);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn a_start_that_is_given_up_leaves_no_process() {
        let dir = temp_dir("process-given-up");
        let path = place_script(&dir, "engine.sh", "sleep 30").await;
        let program = path.to_str().expect("パス");
        let processes = Processes::new();
        let late = processes
            .start(program, None, Duration::ZERO, &CancellationToken::new())
            .await
            .map(|_| ());
        if let Err(e) = late {
            assert_eq!(
                e.to_text(),
                "timed out before the process started; check the path and the volume"
            );
        }
        let cancel = CancellationToken::new();
        cancel.cancel();
        let cancelled = processes.start(program, None, LONG, &cancel).await;
        assert!(matches!(cancelled, Err(EngineError::Cancelled(_))));
        until("起動の処理", || {
            *processes.records.starting.borrow() == 0
        })
        .await;
        until("プロセス", || processes.count() == 0).await;
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_path_in_the_log_is_one_bounded_line() {
        let line = start_line(Path::new(&format!("/x\n{}", "\u{10ffff}".repeat(50_000))));
        assert!(
            line.len() <= crate::engine::logging::MAX_LINE_BYTES,
            "{}",
            line.len()
        );
        assert!(!line.contains('\n'));
        let usual = "/Users/someone/Library/Application Support/obs-shogi/engines/Yane/Yane";
        assert_eq!(
            start_line(Path::new(usual)),
            format!("start: path='{usual}'")
        );
    }
}

#[cfg(windows)]
#[cfg(test)]
mod on_windows {
    use test_support::dir::temp_dir;

    use super::*;

    const PRINT_CONSOLE_WINDOW: &str = "Add-Type -Namespace ObsShogi -Name Console \
        -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern System.IntPtr GetConsoleWindow();'; \
        [ObsShogi.Console]::GetConsoleWindow().ToInt64()";

    #[tokio::test]
    async fn an_engine_starts_without_a_console_window_on_windows() {
        let dir = temp_dir("process-console-window");
        let mut command = engine_command(Path::new("powershell.exe"), &dir);
        command
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                PRINT_CONSOLE_WINDOW,
            ])
            .stdin(Stdio::null());
        let output = command.output().await.expect("powershell を起動できない");
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        assert_eq!(String::from_utf8_lossy(&output.stdout).trim(), "0");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
