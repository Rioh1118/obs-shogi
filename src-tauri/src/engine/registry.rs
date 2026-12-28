//! エンジンのプロセスの起動、ID による参照、終了。実行ファイルの検査、起動中のプロセスの管理、終了の手順を
//! 隠蔽する。

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use tokio::sync::RwLock;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

use crate::engine::child::{self, EngineChild, KillOutcome, KILL_TIMEOUT};
use crate::engine::logging::{shown, with_cause, MAX_SUMMARY_LEN};
use crate::engine::protocol::{self, EngineShutdown, UsiProtocol};
use crate::engine::types::{EngineError, EngineInfo, TIMED_OUT};

const LOGT: &str = "obs_shogi::engine::registry";

/// 実行ファイルのパスの解決と、プロセスの起動の上限の時間。`usiok` を待つ時間は含まない
// TODO(#381): 上限を超えた後に起動したプロセスも、`shutdown_all` で終了させる。
pub const SPAWN_TIMEOUT: Duration = Duration::from_secs(10);

const QUIT_GRACE: Duration = Duration::from_millis(300);

/// 起動したプロセスの ID
pub type EngineId = String;

/// `usiok` を受信した、1つのエンジンのプロセス
pub struct EngineProcess {
    pub id: EngineId,
    engine_path: String,
    pub info: EngineInfo,
    protocol: UsiProtocol,
    shutdown: EngineShutdown,
}

impl EngineProcess {
    /// USI の手順のハンドルを返す。プロセスを終了させる場合は、`EngineRegistry` の関数を呼び出す。
    pub fn protocol(&self) -> UsiProtocol {
        self.protocol.clone()
    }
}

impl std::fmt::Debug for EngineProcess {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("EngineProcess")
            .field("id", &self.id)
            .field("engine_path", &self.engine_path)
            .field("name", &self.info.name)
            .finish_non_exhaustive()
    }
}

/// エンジンのプロセスのレジストリ。アプリに1つだけ作成する。
///
/// 同じ実行ファイルのプロセスを共有しない。`spawn` は、呼び出しのたびに新しいプロセスを起動する。
#[derive(Debug, Default)]
pub struct EngineRegistry {
    processes: RwLock<HashMap<EngineId, Arc<EngineProcess>>>,

    // TODO(#368): `shutdown_all` の後に追加されたプロセスを終了させる。
    starting: RwLock<Vec<EngineShutdown>>,
}

impl EngineRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    /// エンジンを起動して、`usiok` を受信してから返す。
    ///
    /// `work_dir` が `None` の場合は、リンクを解決した実行ファイルのフォルダを、作業フォルダにする。
    /// `spawn_timeout` と `info_timeout` は順に適用するので、最大で2つの合計の時間を待つ。
    ///
    /// # エラー
    ///
    /// - `EngineError::StartupFailed`: `engine_path` が存在するファイルではない、`work_dir` が存在するフォルダでは
    ///   ない、OS が起動できない、`info_timeout` までに `usiok` が返らない、`id name` が返らない
    /// - `EngineError::Timeout`: `spawn_timeout` までにプロセスが起動しない、`usi` の書き込みが完了しない
    /// - `EngineError::CommunicationFailed`: `usiok` の前に、プロセスが終了した
    ///
    /// 失敗した場合は、起動したプロセスを終了させる。
    pub async fn spawn(
        &self,
        engine_path: &str,
        work_dir: Option<&str>,
        spawn_timeout: Duration,
        info_timeout: Duration,
    ) -> Result<Arc<EngineProcess>, EngineError> {
        self.spawn_cancellable(
            engine_path,
            work_dir,
            spawn_timeout,
            info_timeout,
            &CancellationToken::new(),
        )
        .await
    }

    /// `spawn` と同じ処理を、`cancel` で取り消せる。
    ///
    /// 取り消しは `cancel` で実行する。`usiok` を待っている間に future をドロップすると、プロセスは
    /// `shutdown_all` を呼び出すまで残る。`usiok` を受信した後の取り消しは反映しないので、呼び出し側が、戻り値の
    /// ID で終了させる。
    ///
    /// # エラー
    ///
    /// `spawn` のエラーに加えて、取り消した場合に `EngineError::Cancelled` を返す。
    pub async fn spawn_cancellable(
        &self,
        engine_path: &str,
        work_dir: Option<&str>,
        spawn_timeout: Duration,
        info_timeout: Duration,
        cancel: &CancellationToken,
    ) -> Result<Arc<EngineProcess>, EngineError> {
        if cancel.is_cancelled() {
            return Err(cancelled_while_starting());
        }
        let path_for_task = engine_path.to_string();
        let dir_for_task = work_dir.map(|d| d.to_string());
        let started = tokio::task::spawn_blocking(move || {
            let resolved = std::fs::canonicalize(&path_for_task).map_err(|e| {
                EngineError::StartupFailed(
                    format!("engine_path is not a valid existing path: {e}").into(),
                )
            })?;
            if !resolved.is_file() {
                return Err(EngineError::StartupFailed(
                    "engine_path must point to an existing file"
                        .to_string()
                        .into(),
                ));
            }

            let engine_path = resolved.to_string_lossy().to_string();
            let work_dir = match dir_for_task {
                Some(dir) => {
                    let resolved = std::fs::canonicalize(&dir).map_err(|e| {
                        EngineError::StartupFailed(
                            format!("work_dir is not a valid existing path: {e}").into(),
                        )
                    })?;
                    if !resolved.is_dir() {
                        return Err(EngineError::StartupFailed(
                            "work_dir must point to an existing directory"
                                .to_string()
                                .into(),
                        ));
                    }
                    resolved.to_string_lossy().to_string()
                }
                None => resolved
                    .parent()
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_else(|| ".".to_string()),
            };

            log::info!(target: LOGT, "{}", spawn_start_line(&engine_path));

            let spawned = child::spawn(
                std::path::Path::new(&engine_path),
                std::path::Path::new(&work_dir),
            )
            .map_err(|e| {
                let why = with_cause(&e);
                log::error!(target: LOGT, "spawn: failed: {why}");
                EngineError::StartupFailed(format!("Failed to spawn engine: {why}").into())
            })?;
            Ok((engine_path, spawned))
        });

        let mut started = started;
        let waited = tokio::select! {
            biased;
            _ = cancel.cancelled() => None,
            waited = tokio::time::timeout(spawn_timeout, &mut started) => Some(waited),
        };
        let Some(waited) = waited else {
            tokio::spawn(dispose_late_spawn(started));
            return Err(cancelled_while_starting());
        };
        let (engine_path, spawned) = match waited {
            Ok(Ok(Ok(started))) => started,
            Ok(Ok(Err(e))) => return Err(e),
            Ok(Err(e)) => {
                return Err(EngineError::StartupFailed(
                    format!("failed to run the spawn task: {e}").into(),
                ))
            }
            Err(_) => {
                log::error!(target: LOGT, "spawn: timed out before the process started");
                tokio::spawn(dispose_late_spawn(started));
                return Err(EngineError::Timeout(format!(
                    "{TIMED_OUT} before the process started; check the path and the volume"
                )));
            }
        };

        if cancel.is_cancelled() {
            drop(spawned);
            return Err(cancelled_while_starting());
        }
        let (protocol, shutdown) = protocol::attach(spawned);

        self.starting.write().await.push(shutdown.clone());

        let answered = tokio::select! {
            biased;
            _ = cancel.cancelled() => Err(cancelled_while_starting()),
            answered = protocol.identify(info_timeout) => answered,
        };
        let info = match answered {
            Ok(info) => info,
            Err(e) => {
                self.forget_starting(&shutdown).await;
                shutdown.kill_engine().await;
                return Err(e);
            }
        };

        let id = Uuid::new_v4().to_string();
        let process = Arc::new(EngineProcess {
            id: id.clone(),
            engine_path,
            info,
            protocol,
            shutdown,
        });

        self.processes
            .write()
            .await
            .insert(id.clone(), Arc::clone(&process));
        self.forget_starting(&process.shutdown).await;

        log::info!(target: LOGT, "{}", spawn_ok_line(&id, &process.info.name));
        Ok(process)
    }
}

fn cancelled_while_starting() -> EngineError {
    EngineError::Cancelled("the engine was stopped while starting".to_string())
}

fn spawn_ok_line(id: &EngineId, name: &str) -> String {
    format!("spawn: ok id={id} name='{}'", shown(name, MAX_SUMMARY_LEN))
}

const MAX_PATH_IN_LOG_LEN: usize = 256;

fn spawn_start_line(path: &str) -> String {
    format!("spawn: start path='{}'", shown(path, MAX_PATH_IN_LOG_LEN))
}

fn disposing_line(path: &str) -> String {
    format!(
        "spawn: disposing a late engine path='{}'",
        shown(path, MAX_PATH_IN_LOG_LEN)
    )
}

async fn dispose_late_spawn(
    started: tokio::task::JoinHandle<Result<(String, EngineChild), EngineError>>,
) {
    let Ok(Ok((path, child))) = started.await else {
        return;
    };
    log::warn!(target: LOGT, "{}", disposing_line(&path));

    match child.kill_and_wait(KILL_TIMEOUT).await {
        KillOutcome::Ended(_) | KillOutcome::AlreadyRequested | KillOutcome::AlreadyExited => {}
        KillOutcome::WatcherGone => log::error!(
            target: LOGT,
            "spawn: the exit watcher of a late engine is gone; it may still be running"
        ),
        KillOutcome::TimedOut => log::error!(
            target: LOGT,
            "spawn: a late engine did not end in time; it may still be running"
        ),
    }
}

impl EngineRegistry {
    /// ID のプロセスを返す。`usiok` を待っているプロセスは返さない。
    pub async fn get(&self, id: &str) -> Option<Arc<EngineProcess>> {
        self.processes.read().await.get(id).cloned()
    }

    /// `quit` を送り、プロセスが自分で終了することを短い時間だけ待ってから、終了させる。ID のプロセスがない場合は、
    /// 何もしない。
    pub async fn shutdown(&self, id: &str) {
        let process = self.processes.write().await.remove(id);
        let Some(process) = process else {
            log::debug!(target: LOGT, "shutdown: unknown id={}", id);
            return;
        };
        Self::terminate(&process).await;
    }

    /// `quit` を送らないで、プロセスを終了させる。`stop` に `bestmove` を返さないエンジンに使用する。ID のプロセスが
    /// ない場合は、何もしない。
    pub async fn kill(&self, id: &str) {
        let process = self.processes.write().await.remove(id);
        if let Some(process) = process {
            process.shutdown.kill_engine().await;
        }
    }

    /// 全部のプロセスを終了させる。`usiok` を待っているプロセスを含む。
    pub async fn shutdown_all(&self) {
        let starting: Vec<EngineShutdown> = self.starting.write().await.drain(..).collect();
        for shutdown in starting {
            log::info!(target: LOGT, "shutdown: killing an engine that was still starting");
            shutdown.kill_engine().await;
        }

        let processes: Vec<Arc<EngineProcess>> = self
            .processes
            .write()
            .await
            .drain()
            .map(|(_, p)| p)
            .collect();
        Self::terminate_together(processes).await;
    }

    /// 複数のプロセスを、同時に `shutdown` と同じ手順で終了させる。ない ID は無視する。
    pub async fn shutdown_each(&self, ids: &[EngineId]) {
        let processes: Vec<Arc<EngineProcess>> = {
            let mut registered = self.processes.write().await;
            ids.iter().filter_map(|id| registered.remove(id)).collect()
        };
        Self::terminate_together(processes).await;
    }

    async fn terminate_together(processes: Vec<Arc<EngineProcess>>) {
        let mut ending = tokio::task::JoinSet::new();
        for process in processes {
            ending.spawn(async move { Self::terminate(&process).await });
        }
        while ending.join_next().await.is_some() {}
    }

    async fn forget_starting(&self, shutdown: &EngineShutdown) {
        self.starting
            .write()
            .await
            .retain(|starting| !starting.same_process(shutdown));
    }

    #[cfg(test)]
    pub async fn ids(&self) -> Vec<EngineId> {
        self.processes.read().await.keys().cloned().collect()
    }

    async fn terminate(process: &EngineProcess) {
        log::info!(target: LOGT, "shutdown: id={}", process.id);

        process.shutdown.quit().await;

        if !process.shutdown.wait_exit(QUIT_GRACE).await {
            log::debug!(target: LOGT, "shutdown: no exit within {QUIT_GRACE:?} after quit");
        }

        process.shutdown.kill_engine().await;
    }
}

#[cfg(all(test, unix))]
pub(crate) mod script {
    pub(crate) use crate::engine::child::script::place_script;
}

#[cfg(test)]
mod tests {
    use super::*;

    use crate::engine::logging::LOG_FILE_BUDGET;
    use crate::engine::types::{engine_error_text, StartupReason};

    #[test]
    fn the_registry_lines_cannot_rotate_the_log_or_forge_a_line() {
        const SHARE: u128 = 50;

        let heavy = "\u{10ffff}".repeat(LOG_FILE_BUDGET as usize / 4);
        let id = Uuid::new_v4().to_string();

        for (line, floor) in [
            (spawn_ok_line(&id, &heavy), MAX_SUMMARY_LEN),
            (spawn_start_line(&heavy), MAX_PATH_IN_LOG_LEN),
            (disposing_line(&heavy), MAX_PATH_IN_LOG_LEN),
        ] {
            assert!(
                line.chars().filter(|c| c.len_utf8() == 4).count() >= floor,
                "最悪の文字が潰されている。詰める文字を選び直すこと: {line:.40}"
            );
            assert!(
                line.len() as u128 * SHARE <= LOG_FILE_BUDGET,
                "レジストリの1行が予算の1/{SHARE} を超える（{} バイト）",
                line.len()
            );
        }

        let representative =
            "/Users/someone/Library/Application Support/obs-shogi/engines/YaneuraOu/YaneuraOu"
                .to_string();
        for real in [
            Some(representative),
            std::env::current_exe()
                .ok()
                .map(|p| p.to_string_lossy().into_owned()),
        ]
        .into_iter()
        .flatten()
        {
            assert!(
                !spawn_start_line(&real).ends_with("…'"),
                "実運用の長さのパスが切れている: {real}"
            );
        }

        let forged = "/x/eng\n2026-09-03 ERROR forged line";
        for line in [
            spawn_ok_line(&id, forged),
            spawn_start_line(forged),
            disposing_line(forged),
        ] {
            assert!(
                !line.contains('\n'),
                "改行をそのまま通している。この後ろに好きなログ行を作れる: {line:?}"
            );
        }
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_spawn_failure_keeps_the_reason_the_os_gave() {
        use std::os::unix::fs::PermissionsExt;

        let dir = test_support::dir::temp_dir("engine-not-executable");
        let path = dir.join("engine");
        std::fs::write(&path, b"#!/bin/sh\nexit 0\n").expect("置けている");
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).expect("権限");

        let quick = Duration::from_millis(500);
        let error = EngineRegistry::new()
            .spawn(path.to_str().expect("パス"), None, quick, quick)
            .await
            .expect_err("実行権限の無いファイルを起こしている");

        let text = format!("{error}");
        assert!(
            text.contains("os error") || text.contains("Permission denied"),
            "OS が言った理由が消えている: {text}"
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_file_that_is_not_a_usi_engine_does_not_claim_the_retry_marker() {
        let waited = Duration::from_millis(400);
        let error = EngineRegistry::new()
            .spawn("/bin/cat", None, SPAWN_TIMEOUT, waited)
            .await
            .expect_err("`usiok` を返さない実行ファイルで起動が成功している");

        let text = engine_error_text(&error);
        assert!(
            !text.starts_with(TIMED_OUT),
            "設定の誤りが再試行の目印を名乗っている: {text}"
        );
        assert!(
            matches!(&error, EngineError::StartupFailed(detail) if matches!(detail.reason, StartupReason::NoUsiOk { .. })),
            "何に答えなかったのかが断り文句から読めない: {text}"
        );
        assert!(
            text.contains(&format!("{waited:?}")),
            "待った長さが文言に載っていない（丸めて消えている）: {text}"
        );
    }

    #[tokio::test]
    async fn spawn_refuses_anything_that_is_not_an_existing_file() {
        let registry = EngineRegistry::new();
        let quick = Duration::from_millis(200);

        let error = registry
            .spawn(env!("CARGO_MANIFEST_DIR"), None, quick, quick)
            .await
            .expect_err("ディレクトリを実行ファイルとして起こしている");
        assert!(
            format!("{error}").contains("existing file"),
            "断る理由が変わっている: {error}"
        );

        registry
            .spawn("/nonexistent/engine", None, quick, quick)
            .await
            .expect_err("存在しないパスを起こしている");

        let error = registry
            .spawn(
                concat!(env!("CARGO_MANIFEST_DIR"), "/Cargo.toml"),
                Some("/nonexistent/dir"),
                quick,
                quick,
            )
            .await
            .expect_err("存在しない work_dir を通している");
        assert!(
            format!("{error}").contains("work_dir"),
            "断る理由が変わっている: {error}"
        );
    }

    #[tokio::test]
    async fn spawn_refuses_a_work_dir_that_is_a_file() {
        let quick = Duration::from_millis(200);
        let manifest = concat!(env!("CARGO_MANIFEST_DIR"), "/Cargo.toml");
        let error = EngineRegistry::new()
            .spawn(manifest, Some(manifest), quick, quick)
            .await
            .expect_err("ファイルを work_dir として通している");
        assert!(
            format!("{error}").contains("work_dir must point to an existing directory"),
            "断る理由が変わっている: {error}"
        );
    }

    #[cfg(unix)]
    mod processes {
        use super::*;
        use crate::engine::registry::script::place_script;
        use std::path::{Path, PathBuf};
        use test_support::dir::temp_dir;
        use tokio_util::sync::CancellationToken;

        const NAMES_ITS_CWD: &str = r#"while read line; do
  case "$line" in
    usi) printf 'id name %s\nusiok\n' "$(pwd -P)" ;;
  esac
done"#;

        const SILENT: &str = "exec sleep 30";

        fn engine(path: &Path) -> &str {
            path.to_str().expect("パス")
        }

        fn stubborn(pid_file: &Path) -> String {
            format!(
                r#"echo $$ > '{}'
while read line; do
  case "$line" in
    usi) printf 'id name Stubborn\nusiok\n' ;;
  esac
done
exec sleep 30"#,
                pid_file.display()
            )
        }

        fn is_alive(pid_file: &Path) -> bool {
            let pid = std::fs::read_to_string(pid_file).expect("PID が書かれている");
            let pid = pid.trim().parse().expect("PID は数");
            rustix::process::Pid::from_raw(pid)
                .is_some_and(|pid| rustix::process::test_kill_process(pid).is_ok())
        }

        async fn wait_until_starting(registry: &EngineRegistry) {
            tokio::time::timeout(Duration::from_secs(10), async {
                while registry.starting.read().await.is_empty() {
                    tokio::time::sleep(Duration::from_millis(10)).await;
                }
            })
            .await
            .expect("起動中の置き場に載らない");
        }

        #[tokio::test]
        async fn the_default_cwd_is_the_folder_of_the_resolved_executable() {
            let dir = temp_dir("registry-cwd");
            let real = dir.join("real");
            let linked = dir.join("linked");
            std::fs::create_dir_all(&real).expect("フォルダを作れる");
            std::fs::create_dir_all(&linked).expect("フォルダを作れる");
            let path = place_script(&real, "engine.sh", NAMES_ITS_CWD).await;
            let link = linked.join("engine.sh");
            std::os::unix::fs::symlink(&path, &link).expect("リンクを張れる");

            let registry = EngineRegistry::new();
            let process = registry
                .spawn(engine(&link), None, SPAWN_TIMEOUT, Duration::from_secs(10))
                .await
                .expect("起動できる");

            let expected: PathBuf = std::fs::canonicalize(&real).expect("解決できる");
            assert_eq!(process.info.name, expected.to_string_lossy());
            assert!(registry.starting.read().await.is_empty());
            registry.kill(&process.id).await;
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn every_way_of_ending_ends_an_engine_that_ignores_quit() {
            let dir = temp_dir("registry-stubborn");
            let registry = EngineRegistry::new();

            for (i, end) in ["shutdown", "kill", "shutdown_all"].into_iter().enumerate() {
                let pid_file = dir.join(format!("{i}.pid"));
                let path = place_script(&dir, &format!("{i}.sh"), &stubborn(&pid_file)).await;
                let process = registry
                    .spawn(engine(&path), None, SPAWN_TIMEOUT, Duration::from_secs(10))
                    .await
                    .expect("起動できる");
                assert!(is_alive(&pid_file), "{end}: 起きていない");

                match end {
                    "shutdown" => registry.shutdown(&process.id).await,
                    "kill" => registry.kill(&process.id).await,
                    _ => registry.shutdown_all().await,
                }
                assert!(!is_alive(&pid_file), "{end}: 返った後も生きている");
                assert!(
                    registry.get(&process.id).await.is_none(),
                    "{end}: レジストリに残っている"
                );
            }
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn shutdown_sends_quit_before_ending_the_engine() {
            let dir = temp_dir("registry-quit");
            let said_bye = dir.join("bye");
            let body = format!(
                r#"while read line; do
  case "$line" in
    usi) printf 'id name Polite\nusiok\n' ;;
    quit) echo bye > '{}'; exit 0 ;;
  esac
done"#,
                said_bye.display()
            );
            let path = place_script(&dir, "engine.sh", &body).await;
            let registry = EngineRegistry::new();
            let process = registry
                .spawn(engine(&path), None, SPAWN_TIMEOUT, Duration::from_secs(10))
                .await
                .expect("起動できる");

            registry.shutdown(&process.id).await;
            assert!(said_bye.exists(), "`quit` を受け取っていない");
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn shutdown_returns_as_soon_as_the_engine_exits_on_quit() {
            let dir = temp_dir("registry-quick-quit");
            let body = r#"while read line; do
  case "$line" in
    usi) printf 'id name Polite\nusiok\n' ;;
    quit) exit 0 ;;
  esac
done"#;
            let path = place_script(&dir, "engine.sh", body).await;
            let registry = EngineRegistry::new();
            let process = registry
                .spawn(engine(&path), None, SPAWN_TIMEOUT, Duration::from_secs(10))
                .await
                .expect("起動できる");

            let started = std::time::Instant::now();
            registry.shutdown(&process.id).await;
            let took = started.elapsed();

            assert!(took < QUIT_GRACE, "終わった後も待っている: {took:?}");
            let _ = std::fs::remove_dir_all(&dir);
        }

        async fn spawn_stubborn(
            registry: &EngineRegistry,
            dir: &Path,
            count: usize,
        ) -> Vec<(EngineId, PathBuf)> {
            let mut spawned = Vec::new();
            for i in 0..count {
                let pid_file = dir.join(format!("{i}.pid"));
                let path = place_script(dir, &format!("{i}.sh"), &stubborn(&pid_file)).await;
                let process = registry
                    .spawn(engine(&path), None, SPAWN_TIMEOUT, Duration::from_secs(10))
                    .await
                    .expect("起動できる");
                spawned.push((process.id.clone(), pid_file));
            }
            spawned
        }

        #[tokio::test]
        async fn several_engines_are_ended_together() {
            const COUNT: u32 = 3;
            let dir = temp_dir("registry-together");
            let registry = EngineRegistry::new();

            for end in ["shutdown_all", "shutdown_each"] {
                let spawned = spawn_stubborn(&registry, &dir, COUNT as usize).await;
                let ids: Vec<EngineId> = spawned.iter().map(|(id, _)| id.clone()).collect();

                let started = std::time::Instant::now();
                match end {
                    "shutdown_all" => registry.shutdown_all().await,
                    _ => registry.shutdown_each(&ids).await,
                }
                let took = started.elapsed();

                assert!(
                    took < QUIT_GRACE * (COUNT - 1),
                    "{end}: 1本ずつ落としている: {took:?}"
                );
                for (id, pid_file) in &spawned {
                    assert!(!is_alive(pid_file), "{end}: 返った後も生きている");
                    assert!(registry.get(id).await.is_none(), "{end}: 残っている");
                }
            }
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn shutdown_all_ends_an_engine_that_is_still_starting() {
            let dir = temp_dir("registry-shutdown-starting");
            let path = place_script(&dir, "engine.sh", SILENT).await;
            let registry = Arc::new(EngineRegistry::new());

            let starting = tokio::spawn({
                let registry = Arc::clone(&registry);
                let path = engine(&path).to_string();
                async move {
                    registry
                        .spawn(&path, None, SPAWN_TIMEOUT, Duration::from_secs(60))
                        .await
                }
            });
            wait_until_starting(&registry).await;
            registry.shutdown_all().await;

            let started = tokio::time::timeout(Duration::from_secs(10), starting)
                .await
                .expect("落とした後も `usiok` を待ち続けている")
                .expect("起動のタスクが落ちた");
            let Err(_) = started else {
                panic!("落としたのに起動が成功している");
            };
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn cancelling_while_waiting_for_usiok_leaves_nothing_starting() {
            let dir = temp_dir("registry-cancel-starting");
            let path = place_script(&dir, "engine.sh", SILENT).await;
            let registry = Arc::new(EngineRegistry::new());
            let cancel = CancellationToken::new();

            let starting = tokio::spawn({
                let registry = Arc::clone(&registry);
                let path = engine(&path).to_string();
                let cancel = cancel.clone();
                async move {
                    registry
                        .spawn_cancellable(
                            &path,
                            None,
                            SPAWN_TIMEOUT,
                            Duration::from_secs(60),
                            &cancel,
                        )
                        .await
                }
            });
            wait_until_starting(&registry).await;
            cancel.cancel();

            let started = tokio::time::timeout(Duration::from_secs(10), starting)
                .await
                .expect("取り消した後も `usiok` を待ち続けている")
                .expect("起動のタスクが落ちた");
            assert!(
                matches!(started, Err(EngineError::Cancelled(_))),
                "{started:?}"
            );
            assert!(registry.starting.read().await.is_empty());
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}
