//! 起動済みのエンジンプロセスを ID で引けるレジストリ。
//!
//! 隠すのは、どのエンジンのプロセスが生きているか。`usiok` を待っている起動中のものも数え、
//! 落とすときに漏らさない。本体にも起動中の置き場にも居ない区間は `EngineRegistry` の `starting` の doc。
//!
//! 対局は先手・後手で別々のプロセスを同時に持ち、解析のプロセスも同じレジストリに載る。
//! プロセスを起動する経路をこのファイルの `spawn_cancellable`（`spawn` もここを通る）
//! 1本に絞ってあるのは、実行ファイルの検査を通らない起動経路を後から足せないようにするため。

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

/// プロセスが起き上がるまでに待つ上限。`usiok` を待つ上限（`info_timeout`）とは別。
///
/// こちらが縛るのはパスの解決と `fork`/`exec` だけで、応答しないネットワークボリューム上の
/// `engine_path` に対する `canonicalize` は割り込み不能でブロックする。
/// 包まないと `start_game` の future が返らず、フロントの `invoke` は永久に
/// 解決しない（押しても何も起きず、ログにも何も出ない）。
///
/// 超えてもブロッキングのスレッドは残る。`timeout` は `spawn_blocking` を
/// 取り消せないので、そのぶんワーカが1本減ったままになる。
///
/// **超えた後の子プロセスはレジストリのどの置き場にも居ない。** 唯一の参照は
/// `dispose_late_spawn` のタスクで、`shutdown_all` はそれを見つけられない。
/// TODO(#381): 上限を超えた起動も、終了の掃除から見えるようにする。
pub const SPAWN_TIMEOUT: Duration = Duration::from_secs(10);

/// `quit` を送ってから、エンジンが自分で終わるのを待つ上限。超えたら落とす。
///
/// USI は `quit` で自発的に終わることを求めるが、終わらないエンジンは実在する。
/// 待ち切らずに `kill` する側に倒してあるのは、**閉じられないほうが害が大きい**ため。
/// 上限まで寝るのではない。終わったらすぐ次へ進む
const QUIT_GRACE: Duration = Duration::from_millis(300);

/// レジストリの中でプロセスを指す値。
pub type EngineId = String;

/// 起動済みのエンジンプロセス1つ分。
///
/// 「まだ起動していない」状態を持たない。値が作れた時点で `usi` / `usiok` まで
/// 済んでいるので、使う側に `Option<protocol>` の分岐が出ない。
pub struct EngineProcess {
    pub id: EngineId,
    /// `canonicalize` を通した後の絶対パス。呼び出し側が渡した文字列ではない
    engine_path: String,
    pub info: EngineInfo,
    protocol: UsiProtocol,
    /// 落とすハンドル。**レジストリの外へ出さない**——呼び出し側は `UsiProtocol` だけを受け取り、落とせない
    shutdown: EngineShutdown,
}

impl EngineProcess {
    /// このプロセスへ送るハンドル。呼び出し側（検討、対局、申告の取得）はこれだけを持つ。落とすのはレジストリ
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

/// エンジンのプロセスのレジストリ。アプリに1つで、`AppState` が持ち、対局と解析で共有する。
///
/// 1つにするのは終了時の掃除の宛先を1つに保つため。分けると
/// `lib.rs` の終了フックが両方を呼ばなければならず、片方を呼び忘れた
/// ぶんのプロセスはアプリを閉じても残る。
///
/// trait にしない。trait にすると「作る場所が1つ」が型の性質から呼び出し側の約束に下がり、
/// 破っても、落とす呼び出しが知らない ID として成功で返り、プロセスが誰からも引かれずに残る。
///
/// **重複排除ではない。** `spawn` はパスを見ずに毎回新しいプロセスを起こす
/// ので、同じ実行ファイルで解析と対局を同時に走らせれば2本立つ。
/// `get` で既存のプロセスを引き当てられる前提で書かないこと。
///
/// 2つの欄のロックは同時に握らない。起動は `processes` に載せてから `starting` を外し、
/// `shutdown_all` は `starting` を掃いてから `processes` を掃く。どちらも1つずつ取って放す。
#[derive(Debug, Default)]
pub struct EngineRegistry {
    /// `usiok` まで済んだプロセス
    processes: RwLock<HashMap<EngineId, Arc<EngineProcess>>>,

    /// 起動したが、まだ `usiok` を取り切っていないもの。
    ///
    /// **子プロセスは既に走っている。** ここに載ってから `processes` への
    /// 登録まで `info_timeout` の区間があり、その間ここに居ないと
    /// 終了時の掃除から見えない（起動を待たずにアプリを閉じると孤児になる）。
    ///
    /// この区間はここより手前から始まっている。載せるのは `spawn_blocking` が
    /// 解けた後で、子プロセスが走り出すのはその中。そこから載るまでの区間と、
    /// `SPAWN_TIMEOUT` を超えて `dispose_late_spawn` へ渡した後は、
    /// 本体にも起動中の置き場にも居ない。
    /// TODO(#368): 掃除の後に載った起動を落とす。
    /// TODO(#381): 上限を超えた起動も、終了の掃除から見えるようにする。
    starting: RwLock<Vec<EngineShutdown>>,
}

impl EngineRegistry {
    /// 空のレジストリ
    pub fn new() -> Self {
        Self::default()
    }

    /// 実行ファイルを起動し、`usiok` まで済ませてレジストリに載せる。返す値はレジストリと呼び出し側が共有する。
    ///
    /// `engine_path` は絶対パスに解決できる既存ファイルであることを要求する。
    /// `/bin/sh` のような任意バイナリを起動させる経路を塞ぐ最低限のガード。
    ///
    /// `work_dir` が `None` なら、cwd は解決した後の実行ファイルのフォルダ
    /// （シンボリックリンクなら指す先のフォルダ）。
    ///
    /// `spawn_timeout` はプロセスが立ち上がるまで、`info_timeout` はそこから
    /// `usiok` まで。**順に使う**ので、締切で縮めるなら引き算すること——
    /// 対局は全体の締切（`START_TIMEOUT`）を持つので、段階ごとの上限をそのまま
    /// 渡すと締切の外で待つ時間ができる。
    ///
    /// # エラー
    ///
    /// - `StartupFailed`: `engine_path` が在るファイルでない、`work_dir` が在るディレクトリでない、
    ///   OS が起こせなかった、起こす専用スレッドが落ちた
    /// - `Timeout`: `spawn_timeout` の内にプロセスが起き上がらなかった
    /// - `usiok` までの失敗は `UsiProtocol::identify` の答えをそのまま返す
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

    /// `spawn` と同じ。ただし `cancel` が立ったら、`usiok` を受け取るまでの間なら
    /// 起こしたプロセスを落として `Cancelled` で返る。
    ///
    /// 起動中（`usiok` を待っている間）のプロセスはレジストリの本体に居ないので、呼び出し側は ID で
    /// 落とせない。取り消しの引数をここに持たないと、止めたはずの起動が後からレジストリに載る。
    ///
    /// **`usiok` を受け取った後に立った取り消しは見ない。** 返った `EngineProcess` は
    /// レジストリの本体に居るので、呼び出し側が ID で落とす。起こす段階（専用スレッドの fork/exec）の
    /// 最中に立ったら、起き上がるのを待たずに返り、遅れて起きた子は別のタスクが落とす。
    ///
    /// 取り消しは `cancel` で行う。`usiok` を待つ間に future を捨てると、プロセスは
    /// 起動中の置き場に残り、`shutdown_all` まで落ちない。
    ///
    /// # エラー
    ///
    /// `spawn` の失敗に加えて、`cancel` が立ったら `Cancelled`。
    pub async fn spawn_cancellable(
        &self,
        engine_path: &str,
        work_dir: Option<&str>,
        spawn_timeout: Duration,
        info_timeout: Duration,
        cancel: &CancellationToken,
    ) -> Result<Arc<EngineProcess>, EngineError> {
        // **同期の呼び出しをまとめて専用スレッドへ出す。** `canonicalize` も
        // `is_file` も `child::spawn`（中の fork/exec）も同期の
        // システムコールで、`.await` を1つも挟まない。async のタスクの中で
        // 直に呼ぶと `poll` が返らず、同じスレッドに載っている他の対局の
        // `run_loop` / `tick_loop` / `run_writer` が進まない。
        //
        // ネットワークボリューム上のエンジンや、`fork` が重い状況で効く。
        // 対局は2体ぶんを並べて通る。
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
            // `work_dir` が在るディレクトリであることを、起こす前に検査する。
            // `Command::current_dir` に任せると、失敗は起こす段階の OS の失敗になり、
            // どの引数が悪いのかが断り文句に出ない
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

        // `spawn_blocking` は上限を効かせるための前提で、上限そのものではない。
        // 上限を掛ける理由と、超えた後に残るものは `SPAWN_TIMEOUT` の doc
        let mut started = started;
        let waited = tokio::select! {
            biased;
            _ = cancel.cancelled() => None,
            waited = tokio::time::timeout(spawn_timeout, &mut started) => Some(waited),
        };
        let Some(waited) = waited else {
            // 起き上がる前に止められた。時間切れと同じく、遅れて起きた子は別のタスクが落とす
            tokio::spawn(dispose_late_spawn(started));
            return Err(cancelled_while_starting());
        };
        let (engine_path, spawned) = match waited {
            Ok(Ok(Ok(started))) => started,
            Ok(Ok(Err(e))) => return Err(e),
            // 専用スレッドが落ちた。プロセスは起きていない
            Ok(Err(e)) => {
                return Err(EngineError::StartupFailed(
                    format!("failed to run the spawn task: {e}").into(),
                ))
            }
            Err(_) => {
                log::error!(target: LOGT, "spawn: timed out before the process started");
                // **待ち手を捨てない。** 捨てても遅れて起き上がった子は
                // Drop で落ちるが、落とせたかがどこにも残らない。
                // 起き上がるのを別のタスクで待って、落とせたかを記録する
                tokio::spawn(dispose_late_spawn(started));
                return Err(EngineError::Timeout(format!(
                    "{TIMED_OUT} before the process started; check the path and the volume"
                )));
            }
        };

        if cancel.is_cancelled() {
            // 起き上がった後、`usiok` を待つ前に止められた。捨てれば落ちる（`EngineChild` の Drop）
            drop(spawned);
            return Err(cancelled_while_starting());
        }
        let (protocol, shutdown) = protocol::attach(spawned);

        // **起動中の置き場へ先に載せる。** `usiok` を待つ間に終了されると、
        // ここに居ないプロセスは掃除から見えず孤児になる
        self.starting.write().await.push(shutdown.clone());

        // `usiok` を取り切るまではレジストリの本体に載せない。載せてから失敗すると、
        // 誰も参照していないプロセスが残る。
        // `biased`: 取り消しと失敗が同時に揃ったら取り消しを採る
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

        // **レジストリの本体へ載せてから起動中の置き場を外す。** 逆にすると、
        // その間このプロセスはどちらの置き場にも居ない。並行する `shutdown_all` が
        // 素通りして孤児になる。両方に居る側は二度落とすだけで、
        // `kill_engine` の2回目は空振りする（`KillOutcome::AlreadyExited` か
        // `KillOutcome::AlreadyRequested`）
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

/// 起動できたことを記録する1行。
///
/// 名乗りはエンジンが決める。名乗り（`usi_machine.rs` の `finish_naming`）は `id name` の行を
/// 長さも中身も見ずに保持するので、素で載せると長い行を返す実行ファイル
/// ひとつでログの予算（`LOG_FILE_BUDGET`）を一周させられる。
///
/// **切るのは載せるときだけ。** `EngineInfo::name` は画面にも出るので、
/// 入口で切ると利用者が見る名前が変わる。
fn spawn_ok_line(id: &EngineId, name: &str) -> String {
    format!("spawn: ok id={id} name='{}'", shown(name, MAX_SUMMARY_LEN))
}

/// ログに載せるパスの上限。文字数で数える（`shown` の第2引数）。
///
/// `MAX_SUMMARY_LEN` では足りない。実運用のパスは要約の上限を普通に超えるので、
/// そちらで切ると毎回 `…` で終わって、どの実行ファイルを起こしたのかが読めない。
///
/// 長さは元から頭打ちで、`canonicalize` を通った値なので PATH_MAX で止まる。
/// **潰したいのは制御文字のほう。** `canonicalize` も `is_file` も改行を含むファイル名を
/// 通すので、素で載せると `eng\n2026-09-03 ERROR ...` という名前の実行ファイル1つで
/// 偽のログ行を作れる。
///
/// 上の側は予算の式が、下の側は「実運用の長さのパスが `…` で終わらないこと」が止める
/// （どちらも `the_registry_lines_cannot_rotate_the_log_or_forge_a_line`）。
const MAX_PATH_IN_LOG_LEN: usize = 256;

/// 起動を始めたことを記録する1行。パスの検査を通った後、起こす前に書く。
fn spawn_start_line(path: &str) -> String {
    format!("spawn: start path='{}'", shown(path, MAX_PATH_IN_LOG_LEN))
}

/// 上限を超えた後に起き上がったプロセスを落とすことを記録する1行。
fn disposing_line(path: &str) -> String {
    format!(
        "spawn: disposing a late engine path='{}'",
        shown(path, MAX_PATH_IN_LOG_LEN)
    )
}

/// 上限を超えた後に起き上がったプロセスを落とす。
///
/// **落とせなかったことは記録する。** ここへ来る子はレジストリのどの置き場にも居ないので
/// （→ `starting` の doc）、落とし手はこの1回きり。Drop に任せても落ちるが、
/// それだと落とせたかがどこにも残らない。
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
    /// レジストリから1本引く。**`starting` は見ない**（握手が済むまでは載らない）。
    pub async fn get(&self, id: &str) -> Option<Arc<EngineProcess>> {
        self.processes.read().await.get(id).cloned()
    }

    /// レジストリから外して落とす。**知らない ID を渡しても成功扱いにする。**
    /// 呼び出し側は「落ちている」ことだけを要求しており、その要求は満たせている。
    pub async fn shutdown(&self, id: &str) {
        let process = self.processes.write().await.remove(id);
        let Some(process) = process else {
            log::debug!(target: LOGT, "shutdown: unknown id={}", id);
            return;
        };
        Self::terminate(&process).await;
    }

    /// レジストリから外して、**`quit` を送らずに**落とす。`stop` に `bestmove` を返さないエンジンは `quit` でも
    /// 終わらない（`research/engines/usi-measurements.md`）ので、待つ `QUIT_GRACE` が無駄になる
    pub async fn kill(&self, id: &str) {
        let process = self.processes.write().await.remove(id);
        if let Some(process) = process {
            process.shutdown.kill_engine().await;
        }
    }

    /// レジストリと**起動中の置き場**の両方を落とす。
    ///
    /// 起動中のぶんを忘れると、`usiok` を待っている最中に終了されたプロセスが
    /// 孤児として残る。対局の開始は数十秒かかるので、待ち切れずに閉じるのは普通の操作。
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

    /// 渡した ID をレジストリから外し、**並べて**落とす。知らない ID は飛ばす（`shutdown` と同じ）。
    ///
    /// 1本ずつ落とすと、待ちが本数ぶん積み上がる。対局を閉じるときは2本
    pub async fn shutdown_each(&self, ids: &[EngineId]) {
        let processes: Vec<Arc<EngineProcess>> = {
            let mut registered = self.processes.write().await;
            ids.iter().filter_map(|id| registered.remove(id)).collect()
        };
        Self::terminate_together(processes).await;
    }

    /// 並べて落とし、全部が終わるまで待つ
    async fn terminate_together(processes: Vec<Arc<EngineProcess>>) {
        let mut ending = tokio::task::JoinSet::new();
        for process in processes {
            ending.spawn(async move { Self::terminate(&process).await });
        }
        while ending.join_next().await.is_some() {}
    }

    /// 起動中の置き場から外す。**成否に関わらず通す。**
    async fn forget_starting(&self, shutdown: &EngineShutdown) {
        self.starting
            .write()
            .await
            .retain(|starting| !starting.same_process(shutdown));
    }

    /// レジストリに載っているプロセスの ID。
    ///
    /// **`starting`（`usiok` を待っている最中）は含めない。** `GameManager::ids` は
    /// 同じ「途中の集合を含めるか」を逆に決めているので、揃っていると読まないこと——
    /// あちらは「閉じ忘れを拾う」ための関数で、こちらは「いま握手が済んでいるプロセス」。
    ///
    /// 起動の途中で終了フックが走ったときにどう拾うかは `starting` の doc。
    /// 本番の読み手は無く、テストがレジストリの中身を見るのに使う。
    #[cfg(test)]
    pub async fn ids(&self) -> Vec<EngineId> {
        self.processes.read().await.keys().cloned().collect()
    }

    /// 落とす。**返らない経路を作らない。**
    ///
    /// `quit` の上限は書き込みの列の中、`kill` の上限は `kill_engine` の中。
    /// `quit` が超えても `kill` へ進む。待ち続けるよりましだという判断。
    ///
    /// `kill` は `quit` を送らずにシグナルを送り、プロセスが終わるのを見届ける
    /// （`EngineChild::kill_and_wait`）。上の `quit` で自発的に終わったエンジンには
    /// 「もう終わっていた」と返るだけで、stdin だけ閉じて走り続けるエンジンも落ちる。
    async fn terminate(process: &EngineProcess) {
        log::info!(target: LOGT, "shutdown: id={}", process.id);

        // 戻り値は見ない。既に死んでいれば書けなくて当然で、
        // 目的は「死んでいること」。失敗の記録は `run_writer` が残す
        process.shutdown.quit().await;

        if !process.shutdown.wait_exit(QUIT_GRACE).await {
            log::debug!(target: LOGT, "shutdown: no exit within {QUIT_GRACE:?} after quit");
        }

        process.shutdown.kill_engine().await;
    }
}

/// パスを渡して起こす関数（`EngineRegistry::spawn` など）を通すテストの台本。
///
/// 上のレイヤのテストはここを通す（`child` を直に使うと、`tests/layering.rs` の辺を本番にも開く）
#[cfg(all(test, unix))]
pub(crate) mod script {
    pub(crate) use crate::engine::child::script::place_script;
}

#[cfg(test)]
mod tests {
    use super::*;

    use crate::engine::logging::LOG_FILE_BUDGET;
    use crate::engine::types::{engine_error_text, StartupReason};

    /// レジストリが書く3つの1行が、外から来た文字列でログを壊せないこと。
    ///
    /// 外から来る値は2つある。`id name` はエンジンが名乗った値、`path` は
    /// webview が選んだ値。どちらもレジストリは長さも中身も見ずに保持する。
    ///
    /// 見るのは3つ。予算を一周させられないこと（素で載せると1行で診断の
    /// 履歴が全部飛ぶ）、改行を通さないこと（`canonicalize` も `is_file` も
    /// 改行を含むファイル名を通すので、素で載せると偽のログ行を1本作れる）、
    /// 実運用の長さのパスが `…` で終わらないこと（上限の下側。
    /// 縮めると、どの実行ファイルを起こしたのかが読めなくなる）。
    #[test]
    fn the_registry_lines_cannot_rotate_the_log_or_forge_a_line() {
        /// 1行が予算のうち占めてよい割合の逆数
        const SHARE: u128 = 50;

        // **入口に上限が無いので、それだけで予算を使い切る値を渡す。**
        // 上限の倍で試すと、切っていなくても予算に収まってしまい何も測れない。
        // 潰されず（制御文字ではない）、UTF-8 でいちばん重い4バイト文字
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

        // 実運用の長さのパスが `…` で終わらないこと。上限を縮めると、
        // 定数の doc が名指しで避けた状態（どの実行ファイルを起こしたのか
        // 読めない）に戻る。
        //
        // **代表的な深さは固定で持つ。** 走っているマシンの実行ファイルだけに
        // すると、浅い場所へビルドしたときに下限が下がる。実行ファイルは
        // 取れれば併せて見る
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

        // **短い値で改行を見る。** 重い値の後ろに付けると、切り詰めで
        // 改行ごと落ちて「通していない」が空振りする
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

    /// 起こせなかった理由が、OS の言葉まで残ること。
    ///
    /// `usi::Error` の `Display` はバリアントごとの定型文しか出さない。
    /// `EngineIo` は中の `std::io::Error` を丸ごと捨てるので、素で文字列にすると
    /// 利用者に返るのもログに残るのも
    /// 「IO error occurred when communicating with the engine」だけになる。
    ///
    /// 実行権限の無いファイルは、zip から展開したエンジンで最も起きる形。
    /// `canonicalize` も `is_file` も通るので入口の検査は素通りし、
    /// **何を直せばいいかが断り文句から導けない**まま
    /// 「エンジンのパスが違う」の一覧（F-27）に落ちる。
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

    /// 起動できて `usi` に何も返さない実行ファイルが、時間切れを名乗らないこと。
    ///
    /// `/bin/cat` は入口の検査を全部通る（`canonicalize` も `is_file` も
    /// `Command::spawn` も成功する）が、`usi` を送っても `usiok` は来ない。
    /// zip から取り違えた実行ファイル、ラッパースクリプトで起きる形。
    ///
    /// **ここが `Timeout` を名乗ると F-27 の導線が消える。** 時間切れ側は
    /// 「遅かっただけで設定は正しい」の意味に使われるので、受け手は再試行を出す。
    /// 待ち直しても同じ上限を使って同じ結果になり、パスを直す案内は一度も出ない。
    ///
    /// どれだけ待ったのかも文言から読めること。この文言は利用者にそのまま
    /// 見せる契約（F-27）なので、秒で切り捨てると「0秒しか待っていないのに
    /// ファイルのせいにしている」行が画面に出る。締切で上限を削られた側の呼び方
    /// （`game/start.rs` の `prepare_engine`）では1秒未満が実際に起きる。
    #[cfg(unix)]
    #[tokio::test]
    async fn a_file_that_is_not_a_usi_engine_does_not_claim_the_retry_marker() {
        // 起こす側は普通に通るので短くてよい。`usiok` の側だけ、
        // 待ってから諦めたと言える程度に取る。**1秒未満で取る**——
        // 秒に丸める書式に戻したら、下の表明がここで落ちる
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
        // **綴りは変種の中で先頭に置く。** `prepare_engine` はこれを目印に
        // 分類し直すので、途中に在ることを条件にすると外から持ち込める
        assert!(
            matches!(&error, EngineError::StartupFailed(detail) if matches!(detail.reason, StartupReason::NoUsiOk { .. })),
            "何に答えなかったのかが断り文句から読めない: {text}"
        );
        assert!(
            text.contains(&format!("{waited:?}")),
            "待った長さが文言に載っていない（丸めて消えている）: {text}"
        );
    }

    /// `engine_path` が実在するファイルであることを要求すること。
    ///
    /// `start_game` を root 配下の検査から免除する理由がこの検査。
    /// `root_guard.rs` の `EXEMPT` は「起こしてよいかは `EngineRegistry::spawn` の
    /// canonicalize + is_file が見る」と書いているので、ここが抜けると
    /// **免除の根拠ごと消える**——`engine_path` はフロントから来る任意の文字列で、
    /// これが `start_game` と OS の間にある唯一の判定。
    #[tokio::test]
    async fn spawn_refuses_anything_that_is_not_an_existing_file() {
        let registry = EngineRegistry::new();
        let quick = Duration::from_millis(200);

        // ディレクトリ
        let error = registry
            .spawn(env!("CARGO_MANIFEST_DIR"), None, quick, quick)
            .await
            .expect_err("ディレクトリを実行ファイルとして起こしている");
        assert!(
            format!("{error}").contains("existing file"),
            "断る理由が変わっている: {error}"
        );

        // 存在しないパス
        registry
            .spawn("/nonexistent/engine", None, quick, quick)
            .await
            .expect_err("存在しないパスを起こしている");

        // `work_dir` も見る。子プロセスの cwd は相対パスの解決の基点になる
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

    /// `work_dir` はディレクトリであることを要求する。在るファイルも断る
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

    /// 実プロセスで、起動からレジストリと起動中の置き場への出入りまでをテストする
    #[cfg(unix)]
    mod processes {
        use super::*;
        use crate::engine::registry::script::place_script;
        use std::path::{Path, PathBuf};
        use test_support::dir::temp_dir;
        use tokio_util::sync::CancellationToken;

        /// `usi` に、cwd を `id name` にして返す台本
        const NAMES_ITS_CWD: &str = r#"while read line; do
  case "$line" in
    usi) printf 'id name %s\nusiok\n' "$(pwd -P)" ;;
  esac
done"#;

        /// `usi` に何も返さない台本
        const SILENT: &str = "exec sleep 30";

        fn engine(path: &Path) -> &str {
            path.to_str().expect("パス")
        }

        /// 自分の PID を `pid_file` に書き、`usi` に `usiok` を返し、`quit` でも stdin の EOF でも終わらない台本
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

        /// シグナル0を送って検査する。`kill -0` を起こさないのは、子プロセスを作ってよいのが `child` だけだから（`tests/layering.rs`）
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

        /// `work_dir` を渡さなければ、cwd はシンボリックリンクを辿った先の実行ファイルのフォルダ。
        /// 載せた後は起動中の置き場に残さない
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

        /// `shutdown` も `kill` も `shutdown_all` も、`quit` で終わらないエンジンを落としてから返る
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

        /// `shutdown` は落とす前に `quit` を送り、エンジンが自分で終わる間を待つ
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

        /// `quit` で終わるエンジンは、終わったらすぐ返る。上限（`QUIT_GRACE`）まで寝ない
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

        /// 起こした `count` 本の、`quit` で終わらないエンジンと、その PID の置き場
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

        /// 複数を落とすときは並べて待つ。1本ずつだと `quit` で終わらない本数ぶん `QUIT_GRACE` が積もる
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

        /// `usiok` を待っている間の `shutdown_all` は、起動中のプロセスも落とす。起動は待ち切らずに失敗で返る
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

        /// `usiok` を待っている間に取り消すと、`Cancelled` で返り、起動中の置き場にも残さない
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
