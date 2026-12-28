//! エンジンの子プロセスと、その標準入出力。プロセスとパイプの所有、行の分割、プロセスグループの終了の
//! 方法を隠蔽する。USI の行の内容は判定しない。

use std::collections::VecDeque;
use std::path::Path;
use std::process::{ExitStatus, Stdio};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::Duration;

use tokio::io::{AsyncBufRead, AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{ChildStdin, ChildStdout};
use tokio::sync::{oneshot, watch, Mutex};

const LOGT: &str = "obs_shogi::engine::child";

const MAX_LINE: usize = 1024 * 1024;

/// kill の後に、プロセスの終了を待つ時間の上限。超えた場合も、終了の監視は継続する
pub const KILL_TIMEOUT: Duration = Duration::from_secs(2);

const RECENT_LINES: usize = 32;

const RECENT_LINE_CHARS: usize = 512;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Source {
    Stdout,
    Stderr,
}

/// 標準出力から読み取った1件
#[derive(Debug)]
pub enum ReadEvent {
    /// 1行。行末の `\r` と `\n` は含まない。`truncated` は、長さの上限を超えた部分を削除したことを示す
    Line { raw: String, truncated: bool },
    /// 標準出力が終了した、または読み取りに失敗した。この後に行は届かない
    Eof,
}

/// プロセスの終了の結果
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Exit {
    Status(ExitStatus),
    /// OS から終了の状態を取得できなかった
    Unknown,
}

/// プロセスを終了させる依頼の結果
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[must_use = "落とせたか・残ったかを記録しないと、残ったことを知る手掛かりが無くなる"]
pub enum KillOutcome {
    Ended(Exit),
    /// 前の呼び出しが依頼済みで、プロセスはまだ終了していない
    AlreadyRequested,
    /// 依頼する前に、プロセスが終了していた
    AlreadyExited,
    /// 上限の時間までに終了しなかった。プロセスは残っている
    TimedOut,
    /// 終了を監視するタスクが先に終了した。プロセスが残っているかどうかは分からない
    WatcherGone,
}

/// 1つの子プロセスの所有者。ドロップすると、プロセスグループの全部のプロセスを終了させる
#[derive(Debug)]
pub struct EngineChild {
    stdin: Arc<Mutex<Option<ChildStdin>>>,
    writer: StdMutex<Option<ChildWriter>>,
    stdout: StdMutex<Option<ChildStdout>>,
    kill: StdMutex<Option<oneshot::Sender<()>>>,
    diagnostics: ChildDiagnostics,
}

/// 子プロセスの終了の状態と直前の出力を読み取るハンドル。プロセスを所有しないので、保持していても、
/// `EngineChild` のドロップでプロセスが終了する
#[derive(Debug, Clone)]
pub struct ChildDiagnostics {
    exit: watch::Receiver<Option<Exit>>,
    stderr_done: watch::Receiver<bool>,
    recent: Arc<StdMutex<VecDeque<(Source, String)>>>,
}

/// 標準入力への書き込みのハンドル。`EngineChild::take_writer` が1回だけ返す
#[derive(Debug)]
pub struct ChildWriter {
    stdin: Arc<Mutex<Option<ChildStdin>>>,
}

/// 子プロセスを、引数なしで起動する。Unix では、独立したプロセスグループで起動する。
///
/// OS が起動を完了するまで、呼び出したスレッドをブロックする。
///
/// # エラー
///
/// OS が起動を拒否した場合に、そのエラーを返す。
///
/// # パニック
///
/// tokio のランタイムの外で呼び出すと、パニックする。
pub fn spawn(program: &Path, work_dir: &Path) -> std::io::Result<EngineChild> {
    let mut child = engine_command(program, work_dir).spawn()?;

    let pid = child.id();
    let stdin = Arc::new(Mutex::new(child.stdin.take()));
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let recent = Arc::new(StdMutex::new(VecDeque::with_capacity(RECENT_LINES)));
    let (stderr_done_tx, stderr_done_rx) = watch::channel(false);
    match stderr {
        Some(stderr) => {
            let recent = Arc::clone(&recent);
            tokio::spawn(async move {
                read_stderr(BufReader::new(stderr), recent).await;
                let _ = stderr_done_tx.send(true);
            });
        }
        None => {
            let _ = stderr_done_tx.send(true);
        }
    }

    let (kill_tx, kill_rx) = oneshot::channel::<()>();
    let (exit_tx, exit_rx) = watch::channel(None);
    tokio::spawn(async move {
        let waited = tokio::select! {
            waited = child.wait() => waited,
            _ = kill_rx => {
                signal_group(pid);
                if let Err(e) = child.start_kill() {
                    log::warn!(target: LOGT, "kill: could not signal the process: {e}");
                }
                child.wait().await
            }
        };
        let exit = match waited {
            Ok(status) => Exit::Status(status),
            Err(e) => {
                log::warn!(target: LOGT, "wait: failed: {e}");
                Exit::Unknown
            }
        };
        let _ = exit_tx.send(Some(exit));
    });

    Ok(EngineChild {
        writer: StdMutex::new(Some(ChildWriter {
            stdin: Arc::clone(&stdin),
        })),
        stdin,
        stdout: StdMutex::new(stdout),
        kill: StdMutex::new(Some(kill_tx)),
        diagnostics: ChildDiagnostics {
            exit: exit_rx,
            stderr_done: stderr_done_rx,
            recent,
        },
    })
}

fn engine_command(program: &Path, work_dir: &Path) -> tokio::process::Command {
    let mut command = tokio::process::Command::new(program);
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

impl EngineChild {
    /// 書き込みのハンドルを返す。2回目からは `None` を返す。
    pub fn take_writer(&self) -> Option<ChildWriter> {
        lock(&self.writer).take()
    }

    /// 標準出力の読み取りを開始して、真を返す。2回目からは、何もしないで偽を返す。
    ///
    /// `hook` は、読み取りのタスクが1行ごとに呼び出す。最後に `ReadEvent::Eof` を1回だけ渡す。`hook` が
    /// 偽を返すと、読み取りを終了して、`Eof` を渡さない。空白だけの行は渡さない。
    pub fn read_stdout<F>(&self, hook: F) -> bool
    where
        F: FnMut(ReadEvent) -> bool + Send + 'static,
    {
        let Some(stdout) = lock(&self.stdout).take() else {
            return false;
        };
        tokio::spawn(read_stdout(
            BufReader::new(stdout),
            Arc::clone(&self.diagnostics.recent),
            hook,
        ));
        true
    }

    /// プロセスを終了させて、終了を `limit` まで待つ。`quit` は送らない。
    ///
    /// 標準入力への書き込みが停滞していても、終了させる。待つ途中で future をドロップしても、終了の依頼は
    /// 取り消されない。
    pub async fn kill_and_wait(&self, limit: Duration) -> KillOutcome {
        match self.start_kill() {
            Ok(()) => self.diagnostics.wait_killed(limit).await,
            Err(answered) => answered,
        }
    }

    /// 標準入力を閉じて、プロセスの終了を依頼する。終了は待たない。`ChildDiagnostics::wait_killed` で待つ。
    ///
    /// # エラー
    ///
    /// 依頼が不要な場合に、`KillOutcome::AlreadyExited` または `KillOutcome::AlreadyRequested` を返す。
    pub fn start_kill(&self) -> Result<(), KillOutcome> {
        self.close_stdin();
        if self.diagnostics.exit_now().is_some() {
            return Err(KillOutcome::AlreadyExited);
        }
        let Some(tx) = lock(&self.kill).take() else {
            return Err(KillOutcome::AlreadyRequested);
        };
        if tx.send(()).is_err() {
            return Err(KillOutcome::AlreadyExited);
        }
        Ok(())
    }

    fn close_stdin(&self) {
        if let Ok(mut stdin) = self.stdin.try_lock() {
            stdin.take();
            return;
        }
        let stdin = Arc::clone(&self.stdin);
        tokio::spawn(async move {
            stdin.lock().await.take();
        });
    }

    pub fn diagnostics(&self) -> ChildDiagnostics {
        self.diagnostics.clone()
    }
}

/// プロセスの終了を待った結果
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Waited {
    Ended(Exit),
    TimedOut,
    /// 終了を監視するタスクが先に終了した
    WatcherGone,
}

impl ChildDiagnostics {
    /// 終了の結果を返す。終了していない場合は `None` を返す。
    pub fn exit_now(&self) -> Option<Exit> {
        *self.exit.borrow()
    }

    /// プロセスの終了を `limit` まで待つ。プロセスは終了させない。
    pub async fn wait_exit(&self, limit: Duration) -> Waited {
        let mut exit = self.exit.clone();
        let waited = tokio::time::timeout(limit, exit.wait_for(|e| e.is_some()))
            .await
            .map(|watched| watched.map(|exit| *exit));
        match waited {
            Ok(Ok(Some(exit))) => Waited::Ended(exit),
            Ok(Ok(None)) | Ok(Err(_)) => Waited::WatcherGone,
            Err(_) => Waited::TimedOut,
        }
    }

    /// `EngineChild::start_kill` が `Ok` を返した後に、プロセスの終了を `limit` まで待つ。
    pub async fn wait_killed(&self, limit: Duration) -> KillOutcome {
        match self.wait_exit(limit).await {
            Waited::Ended(exit) => KillOutcome::Ended(exit),
            Waited::WatcherGone => KillOutcome::WatcherGone,
            Waited::TimedOut => KillOutcome::TimedOut,
        }
    }

    /// 標準エラー出力の読み取りの完了を、`limit` まで待つ。
    ///
    /// 標準出力と標準エラー出力の終了は別々に届く。終了したプロセスの直前の出力を `recent_lines` で取得する
    /// 前に呼び出す。
    pub async fn settle_output(&self, limit: Duration) {
        let mut done = self.stderr_done.clone();
        let waited = tokio::time::timeout(limit, done.wait_for(|done| *done))
            .await
            .map(|watched| watched.map(|_| ()));
        match waited {
            Ok(Ok(())) | Ok(Err(_)) => {}
            Err(_) => log::debug!(target: LOGT, "settle: stderr did not close within {limit:?}"),
        }
    }

    /// 直前の出力の行を、標準出力と標準エラー出力を区別して、届いた順に返す。行の数と長さは制限されている。
    pub fn recent_lines(&self) -> Vec<(Source, String)> {
        lock(&self.recent).iter().cloned().collect()
    }
}

impl ChildWriter {
    /// `line` と改行を書き込む。
    ///
    /// 書き込みの途中で future をドロップすると、行の一部だけがパイプに残り、エンジンは次の行と連結して
    /// 読み取る。呼び出し側は、上限の時間を超えた場合も future をドロップしない。
    ///
    /// # エラー
    ///
    /// `EngineChild::start_kill` の後は `NotConnected` を返す。
    pub async fn write_line(&self, line: &str) -> std::io::Result<()> {
        let mut guard = self.stdin.lock().await;
        let Some(stdin) = guard.as_mut() else {
            return Err(std::io::Error::new(
                std::io::ErrorKind::NotConnected,
                "stdin has been closed",
            ));
        };
        stdin.write_all(line.as_bytes()).await?;
        stdin.write_all(b"\n").await?;
        stdin.flush().await
    }
}

fn lock<T>(mutex: &StdMutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn remember(recent: &StdMutex<VecDeque<(Source, String)>>, source: Source, text: &str) {
    let mut recent = lock(recent);
    if recent.len() == RECENT_LINES {
        recent.pop_front();
    }
    recent.push_back((source, text.chars().take(RECENT_LINE_CHARS).collect()));
}

async fn read_stdout<R, F>(
    mut reader: R,
    recent: Arc<StdMutex<VecDeque<(Source, String)>>>,
    mut hook: F,
) where
    R: AsyncBufRead + Unpin,
    F: FnMut(ReadEvent) -> bool,
{
    loop {
        match read_bounded_line(&mut reader, MAX_LINE).await {
            Ok(Some(line)) => {
                let text = String::from_utf8_lossy(&line.bytes);
                let text = text.trim_end_matches(['\r', '\n']);
                if text.trim().is_empty() {
                    continue;
                }
                remember(&recent, Source::Stdout, text);
                if !hook(ReadEvent::Line {
                    raw: text.to_string(),
                    truncated: line.truncated,
                }) {
                    return;
                }
            }
            Ok(None) | Err(_) => {
                hook(ReadEvent::Eof);
                return;
            }
        }
    }
}

async fn read_stderr<R>(mut reader: R, recent: Arc<StdMutex<VecDeque<(Source, String)>>>)
where
    R: AsyncBufRead + Unpin,
{
    while let Ok(Some(line)) = read_bounded_line(&mut reader, MAX_LINE).await {
        let text = String::from_utf8_lossy(&line.bytes);
        let text = text.trim_end_matches(['\r', '\n']);
        if !text.trim().is_empty() {
            remember(&recent, Source::Stderr, text);
        }
    }
}

struct BoundedLine {
    bytes: Vec<u8>,
    truncated: bool,
}

async fn read_bounded_line<R>(reader: &mut R, max: usize) -> std::io::Result<Option<BoundedLine>>
where
    R: AsyncBufRead + Unpin,
{
    let mut bytes = Vec::new();
    let mut truncated = false;
    let mut read_any = false;
    loop {
        let available = reader.fill_buf().await?;
        if available.is_empty() {
            return Ok(read_any.then_some(BoundedLine { bytes, truncated }));
        }
        read_any = true;
        let (content, found_newline) = match available.iter().position(|b| *b == b'\n') {
            Some(i) => (&available[..i], true),
            None => (available, false),
        };
        let room = max.saturating_sub(bytes.len());
        if content.len() > room {
            truncated = true;
        }
        bytes.extend_from_slice(&content[..content.len().min(room)]);
        let used = content.len() + usize::from(found_newline);
        reader.consume(used);
        if found_newline {
            return Ok(Some(BoundedLine { bytes, truncated }));
        }
    }
}

#[cfg(test)]
mod reading_tests {
    use super::*;

    fn reader(bytes: &'static [u8], capacity: usize) -> BufReader<&'static [u8]> {
        BufReader::with_capacity(capacity, bytes)
    }

    async fn lines(bytes: &'static [u8], capacity: usize, max: usize) -> Vec<(Vec<u8>, bool)> {
        let mut reader = reader(bytes, capacity);
        let mut found = Vec::new();
        while let Some(line) = read_bounded_line(&mut reader, max)
            .await
            .expect("バイト列は読み切れる")
        {
            found.push((line.bytes, line.truncated));
        }
        found
    }

    #[tokio::test]
    async fn a_line_of_exactly_max_bytes_is_not_cut() {
        assert_eq!(
            lines(b"abcd\nnext\n", 3, 4).await,
            [(b"abcd".to_vec(), false), (b"next".to_vec(), false)]
        );
    }

    #[tokio::test]
    async fn the_rest_of_a_cut_line_does_not_leak_into_the_next() {
        assert_eq!(
            lines(b"abcdef\nxy\n", 3, 4).await,
            [(b"abcd".to_vec(), true), (b"xy".to_vec(), false)]
        );
        assert_eq!(
            lines("あい\n".as_bytes(), 2, 4).await,
            [(vec![0xE3, 0x81, 0x82, 0xE3], true)]
        );
    }

    #[tokio::test]
    async fn a_line_split_across_reads_and_a_last_line_without_a_newline() {
        assert_eq!(
            lines(b"ab\n\ncd", 1, 16).await,
            [
                (b"ab".to_vec(), false),
                (Vec::new(), false),
                (b"cd".to_vec(), false)
            ]
        );
        assert!(lines(b"", 1, 16).await.is_empty());
    }

    async fn events(bytes: &'static [u8], capacity: usize) -> Vec<ReadEvent> {
        let recent = Arc::new(StdMutex::new(VecDeque::new()));
        let mut found = Vec::new();
        read_stdout(reader(bytes, capacity), recent, |event| {
            found.push(event);
            true
        })
        .await;
        found
    }

    #[tokio::test]
    async fn the_reader_goes_on_whatever_the_line_looks_like() {
        let found = events(b"id name T\r\n\r\n\xff\xfe\nusiok\r\n", 2).await;
        let raws: Vec<Option<&str>> = found
            .iter()
            .map(|event| match event {
                ReadEvent::Line { raw, .. } => Some(raw.as_str()),
                ReadEvent::Eof => None,
            })
            .collect();
        assert_eq!(
            raws,
            [
                Some("id name T"),
                Some("\u{fffd}\u{fffd}"),
                Some("usiok"),
                None
            ]
        );
        assert!(matches!(
            found[2],
            ReadEvent::Line {
                truncated: false,
                ..
            }
        ));
    }

    #[tokio::test]
    async fn stdout_lines_are_kept_and_a_false_hook_stops_reading() {
        let recent = Arc::new(StdMutex::new(VecDeque::new()));
        let mut found = Vec::new();
        read_stdout(
            reader(b"id name T\nusiok\n", 2),
            Arc::clone(&recent),
            |event| {
                found.push(event);
                false
            },
        )
        .await;

        assert!(
            matches!(found.as_slice(), [ReadEvent::Line { raw, .. }] if raw == "id name T"),
            "{found:?}"
        );
        assert_eq!(
            lock(&recent).iter().cloned().collect::<Vec<_>>(),
            [(Source::Stdout, "id name T".to_string())]
        );
    }

    #[tokio::test]
    async fn stderr_lines_are_kept_without_blank_lines() {
        let recent = Arc::new(StdMutex::new(VecDeque::new()));
        read_stderr(reader(b"first\r\n\n  \r\nsecond\n", 2), Arc::clone(&recent)).await;

        assert_eq!(
            lock(&recent).iter().cloned().collect::<Vec<_>>(),
            [
                (Source::Stderr, "first".to_string()),
                (Source::Stderr, "second".to_string())
            ]
        );
    }

    #[test]
    fn recent_output_keeps_the_newest_lines_cut_to_a_length() {
        let recent = StdMutex::new(VecDeque::new());
        for i in 0..RECENT_LINES + 3 {
            remember(&recent, Source::Stdout, &i.to_string());
        }
        let long = "あ".repeat(RECENT_LINE_CHARS + 1);
        remember(&recent, Source::Stderr, &long);

        let kept = lock(&recent);
        assert_eq!(kept.len(), RECENT_LINES);
        assert_eq!(kept[0], (Source::Stdout, "4".to_string()));
        assert_eq!(kept[RECENT_LINES - 1].1.chars().count(), RECENT_LINE_CHARS);
    }
}

#[cfg(all(test, unix))]
pub(crate) mod script {
    use super::{spawn, EngineChild};
    use std::os::unix::fs::PermissionsExt;
    use std::path::{Path, PathBuf};
    use std::time::Duration;

    const BUSY_RETRIES: usize = 100;
    const BUSY_WAIT: Duration = Duration::from_millis(10);

    pub(crate) async fn spawn_script(dir: &Path, body: &str) -> EngineChild {
        let path = write_script(dir, "engine.sh", body);
        spawn_when_not_busy(&path, dir).await
    }

    pub(crate) async fn place_script(dir: &Path, name: &str, body: &str) -> PathBuf {
        let path = write_script(dir, name, body);
        let probe = spawn_when_not_busy(&path, dir).await;
        let outcome = probe.kill_and_wait(super::KILL_TIMEOUT).await;
        assert!(
            !matches!(outcome, super::KillOutcome::TimedOut),
            "テストのために起こした子が落ちない: {}",
            path.display()
        );
        path
    }

    fn write_script(dir: &Path, name: &str, body: &str) -> PathBuf {
        let path = dir.join(name);
        std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).expect("書けない");
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755))
            .expect("権限を変えられない");
        path
    }

    async fn spawn_when_not_busy(path: &Path, dir: &Path) -> EngineChild {
        for _ in 0..BUSY_RETRIES {
            match spawn(path, dir) {
                Err(e) if e.kind() == std::io::ErrorKind::ExecutableFileBusy => {
                    tokio::time::sleep(BUSY_WAIT).await;
                }
                spawned => return spawned.expect("起こせる"),
            }
        }
        panic!("台本が書き込み中のまま起こせない: {}", path.display());
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::script::spawn_script;
    use super::*;
    use test_support::dir::temp_dir;
    use tokio::sync::mpsc;

    async fn read_all(child: &EngineChild) -> Vec<ReadEvent> {
        let (tx, mut rx) = mpsc::unbounded_channel();
        assert!(child.read_stdout(move |event| tx.send(event).is_ok()));
        let mut events = Vec::new();
        while let Some(event) = tokio::time::timeout(Duration::from_secs(10), rx.recv())
            .await
            .expect("上限内に終わらない")
        {
            let eof = matches!(event, ReadEvent::Eof);
            events.push(event);
            if eof {
                break;
            }
        }
        events
    }

    async fn exited(child: &EngineChild) -> Exit {
        match child.diagnostics().wait_exit(Duration::from_secs(10)).await {
            Waited::Ended(exit) => exit,
            other => panic!("終わっていない: {other:?}"),
        }
    }

    fn whole_line(event: &ReadEvent) -> Option<&str> {
        match event {
            ReadEvent::Line {
                raw,
                truncated: false,
            } => Some(raw),
            ReadEvent::Line { .. } | ReadEvent::Eof => None,
        }
    }

    fn is_alive(pid: &str) -> bool {
        std::process::Command::new("kill")
            .args(["-0", pid.trim()])
            .status()
            .is_ok_and(|s| s.success())
    }

    #[tokio::test]
    async fn reading_goes_on_past_lines_it_cannot_parse() {
        let dir = temp_dir("child-lines");
        let child = spawn_script(
            &dir,
            r#"printf 'id name T\n\n\377\376 garbage\ninfo score cp 99999999999999999999\nusiok\n'"#,
        ).await;

        let events = read_all(&child).await;
        let lines: Vec<_> = events
            .iter()
            .filter(|e| !matches!(e, ReadEvent::Eof))
            .map(whole_line)
            .collect();

        assert_eq!(
            lines,
            [
                Some("id name T"),
                Some("\u{fffd}\u{fffd} garbage"),
                Some("info score cp 99999999999999999999"),
                Some("usiok"),
            ],
            "空行は捨て、残り4行は届く: {events:?}"
        );
        assert!(matches!(events.last(), Some(ReadEvent::Eof)));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn an_overlong_line_is_cut_and_marked() {
        let dir = temp_dir("child-long");
        let child = spawn_script(
            &dir,
            &format!(
                "head -c {} /dev/zero | tr '\\000' 'a'; printf '\\nusiok\\n'",
                MAX_LINE * 2
            ),
        )
        .await;

        let events = read_all(&child).await;
        let ReadEvent::Line { raw, truncated } = &events[0] else {
            panic!("最初の行が来ていない: {:?}", events.first());
        };
        assert_eq!(raw.len(), MAX_LINE, "上限で切っていない");
        assert!(truncated, "切ったと添えていない");
        assert_eq!(whole_line(&events[1]), Some("usiok"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn stderr_and_the_exit_status_are_kept() {
        let dir = temp_dir("child-stderr");
        let child = spawn_script(&dir, "echo 'dyld: Library not loaded' >&2; exit 3").await;

        let Exit::Status(status) = exited(&child).await else {
            panic!("終わり方が取れていない");
        };
        assert_eq!(status.code(), Some(3));
        child
            .diagnostics()
            .settle_output(Duration::from_secs(10))
            .await;
        assert_eq!(
            child.diagnostics().recent_lines(),
            [(Source::Stderr, "dyld: Library not loaded".to_string())]
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn settling_waits_for_stderr_that_arrives_after_stdout_closes() {
        let dir = temp_dir("child-late-stderr");
        let child = spawn_script(&dir, "exec 1>&-; sleep 0.3; echo 'late' >&2").await;

        let events = read_all(&child).await;
        assert!(matches!(events.as_slice(), [ReadEvent::Eof]), "{events:?}");
        child
            .diagnostics()
            .settle_output(Duration::from_secs(10))
            .await;
        assert_eq!(
            child.diagnostics().recent_lines(),
            [(Source::Stderr, "late".to_string())]
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn eof_arrives_when_stdout_closes_even_if_stderr_stays_open() {
        let dir = temp_dir("child-stdout-closed");
        let child = spawn_script(&dir, "exec 1>&-; exec sleep 30").await;

        let events = read_all(&child).await;
        assert!(matches!(events.as_slice(), [ReadEvent::Eof]), "{events:?}");
        assert!(matches!(
            child.kill_and_wait(KILL_TIMEOUT).await,
            KillOutcome::Ended(_)
        ));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn a_written_line_arrives_and_kill_ends_the_process() {
        let dir = temp_dir("child-echo");
        let child = spawn_script(&dir, "exec cat").await;
        let (tx, mut rx) = mpsc::unbounded_channel();
        assert!(child.read_stdout(move |event| tx.send(event).is_ok()));
        assert!(!child.read_stdout(|_| true), "2度読み始めている");
        let writer = child.take_writer().expect("書き手が取れる");
        assert!(child.take_writer().is_none(), "書き手を2本渡している");

        writer.write_line("usiok").await.expect("書ける");
        let echoed = tokio::time::timeout(Duration::from_secs(10), rx.recv())
            .await
            .expect("届かない")
            .expect("読み手が消えた");
        assert_eq!(whole_line(&echoed), Some("usiok"));

        assert!(matches!(
            child.kill_and_wait(KILL_TIMEOUT).await,
            KillOutcome::Ended(_)
        ));
        assert_eq!(
            child.kill_and_wait(KILL_TIMEOUT).await,
            KillOutcome::AlreadyExited,
            "終わった後の2度目がリクエストし直している"
        );
        let error = writer
            .write_line("isready")
            .await
            .expect_err("落とした後も書けている");
        assert_eq!(error.kind(), std::io::ErrorKind::NotConnected);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn kill_is_not_blocked_by_a_stuck_write() {
        let dir = temp_dir("child-stuck");
        let child = spawn_script(&dir, "exec sleep 30").await;

        let writer = child.take_writer().expect("書き手が取れる");
        let big = "x".repeat(4 * 1024 * 1024);
        let stuck = tokio::spawn(async move { writer.write_line(&big).await });
        tokio::time::sleep(Duration::from_millis(100)).await;
        assert!(!stuck.is_finished(), "詰まっていない（パイプが大きすぎる）");

        let killed = tokio::time::timeout(KILL_TIMEOUT * 2, child.kill_and_wait(KILL_TIMEOUT))
            .await
            .expect("書き込みが詰まったまま kill が返らない");
        assert!(matches!(killed, KillOutcome::Ended(_)), "{killed:?}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn killing_a_wrapper_also_ends_its_children() {
        let dir = temp_dir("child-grandchild");
        let pid_file = dir.join("grandchild.pid");
        let child = spawn_script(
            &dir,
            &format!("sleep 30 & echo $! > '{}'; wait", pid_file.display()),
        )
        .await;
        let mut grandchild = String::new();
        for _ in 0..1000 {
            if let Ok(pid) = std::fs::read_to_string(&pid_file) {
                if !pid.trim().is_empty() {
                    grandchild = pid;
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        assert!(is_alive(&grandchild), "孫が起きていない");

        assert!(matches!(
            child.kill_and_wait(KILL_TIMEOUT).await,
            KillOutcome::Ended(_)
        ));
        for _ in 0..1000 {
            if !is_alive(&grandchild) {
                break;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        assert!(!is_alive(&grandchild), "孫が孤児として残っている");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn a_grandchild_that_ignores_term_still_ends() {
        let dir = temp_dir("child-grandchild-term");
        let pid_file = dir.join("grandchild.pid");
        let child = spawn_script(
            &dir,
            &format!(
                r#"sh -c 'trap "" TERM; echo $$ > "{}"; exec sleep 30' & wait"#,
                pid_file.display()
            ),
        )
        .await;
        let mut grandchild = String::new();
        for _ in 0..1000 {
            if let Ok(pid) = std::fs::read_to_string(&pid_file) {
                if !pid.trim().is_empty() {
                    grandchild = pid;
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        assert!(is_alive(&grandchild), "孫が起きていない");

        assert!(matches!(
            child.kill_and_wait(KILL_TIMEOUT).await,
            KillOutcome::Ended(_)
        ));
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        while is_alive(&grandchild) && std::time::Instant::now() < deadline {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        assert!(!is_alive(&grandchild), "TERM を無視する孫が残っている");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn a_second_kill_while_the_first_waits_is_already_requested() {
        let dir = temp_dir("child-kill-twice");
        let child = spawn_script(&dir, "exec sleep 30").await;

        let (first, second) = tokio::join!(
            child.kill_and_wait(KILL_TIMEOUT),
            child.kill_and_wait(KILL_TIMEOUT)
        );
        assert!(matches!(first, KillOutcome::Ended(_)), "{first:?}");
        assert_eq!(second, KillOutcome::AlreadyRequested);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_kill_that_cannot_see_the_end_in_time_times_out() {
        let held = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .expect("runtime を作れる");
        let caller = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .expect("runtime を作れる");
        let dir = temp_dir("child-kill-timeout");
        let child = held.block_on(spawn_script(&dir, "exec sleep 30"));

        assert_eq!(
            caller.block_on(child.kill_and_wait(Duration::from_millis(100))),
            KillOutcome::TimedOut
        );
        assert!(matches!(
            held.block_on(child.diagnostics().wait_exit(Duration::from_secs(10))),
            Waited::Ended(_)
        ));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn dropping_the_child_ends_the_process() {
        let dir = temp_dir("child-drop");
        let child = spawn_script(&dir, "exec sleep 30").await;
        let diagnostics = child.diagnostics();
        drop(child);

        assert!(
            matches!(
                diagnostics.wait_exit(Duration::from_secs(10)).await,
                Waited::Ended(_)
            ),
            "捨てても落ちていない"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[cfg(all(test, windows))]
mod on_windows {
    use super::engine_command;
    use std::path::Path;
    use std::process::Stdio;
    use test_support::dir::temp_dir;

    const PRINT_CONSOLE_WINDOW: &str = "Add-Type -Namespace ObsShogi -Name Console \
        -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern System.IntPtr GetConsoleWindow();'; \
        [ObsShogi.Console]::GetConsoleWindow().ToInt64()";

    #[tokio::test]
    async fn an_engine_starts_without_a_console_window_on_windows() {
        let dir = temp_dir("child-console-window");
        let mut command = engine_command(Path::new("powershell.exe"), &dir);
        command
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                PRINT_CONSOLE_WINDOW,
            ])
            .stdin(Stdio::null());
        let output = command.output().await.expect("powershell を起こせない");

        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        assert_eq!(String::from_utf8_lossy(&output.stdout).trim(), "0");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
