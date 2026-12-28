//! 探索を開始できるエンジンの準備と、使用していないエンジンの待機。起動から `usinewgame` までの手順、送る設定の
//! 決定、待機しているプロセスを使用できるかどうかの比較、待機の上限を隠蔽する。

use std::future::Future;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime};

use tokio::sync::oneshot;
use tokio_util::sync::CancellationToken;

use super::ascii_path::prefer_ascii;
use super::error::{remaining, EngineError, StartupReason, TIMED_OUT};
use super::logging::{shown, MAX_SUMMARY_LEN};
use super::options::{self, BookPathSupport, EvalTarget, OptionPlan, Selection};
use super::process::{Ending, Killer, Processes, SPAWN_TIMEOUT};
use super::usi::{Usi, READY_TIMEOUT, USI_OK_TIMEOUT};
use super::wire::{BookChoice, EngineInfo, SetOptionValue, StartWarning};

const LOGT: &str = "obs_shogi::engine::engines";

const FILE_CHECK_TIMEOUT: Duration = Duration::from_secs(2);

const BOOK_PATH_CHECK_LIMIT: Duration = Duration::from_secs(5);

/// `Engines::put_idle` で待機させる時間の上限。超えたプロセスは終了させる
const IDLE_LIMIT: Duration = Duration::from_secs(60);

/// `Engines::put_idle` で待機させるプロセスの数の上限。超えた場合は、先に待機させたプロセスを終了させる
const MAX_IDLE: usize = 2;

/// 必要なエンジンと、利用者が選択した設定。評価関数と定跡を送るオプションの名前は含まない
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EngineSpec {
    pub path: String,
    /// `None` の場合は、リンクを解決した実行ファイルのフォルダである
    pub work_dir: Option<String>,
    /// プリセットの `options` の値
    pub values: Vec<SetOptionValue>,
    /// 評価関数の絶対パス。ファイルとフォルダのどちらでもよい。`None` は、選択していないことを示す
    pub eval_path: Option<String>,
    pub book: Option<BookChoice>,
    pub purpose: Purpose,
}

/// エンジンを使用する機能
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Purpose {
    Analysis,
    Mate,
    Game { ponder: bool },
}

impl Purpose {
    /// アプリが値を固定するオプションを返す。
    pub fn fixed_values(self) -> Vec<SetOptionValue> {
        let fixed = match self {
            Self::Analysis | Self::Mate => [("ConsiderationMode", "true"), ("USI_Ponder", "false")],
            Self::Game { ponder: true } => [("MultiPV", "1"), ("USI_Ponder", "true")],
            Self::Game { ponder: false } => [("MultiPV", "1"), ("USI_Ponder", "false")],
        };
        fixed.map(|(name, value)| option(name, value)).to_vec()
    }
}

impl EngineSpec {
    fn validate(&self) -> Result<(), EngineError> {
        options::validate_selection(&self.values, self.eval_path.as_deref(), self.book.as_ref())
    }
}

/// `readyok` と `usinewgame` までの手順が完了した、1つのエンジンの所有者。複製できない。ドロップすると、
/// プロセスを強制終了する
#[derive(Debug)]
pub struct ReadyEngine {
    usi: Usi,
    info: EngineInfo,
    origin: Origin,
    purpose: Purpose,
    sent: Vec<SetOptionValue>,
    warnings: Vec<StartWarning>,
    /// 起動した時点の確認の結果。設定の再送では確認し直さない
    book_path_support: BookPathSupport,
    /// 起動した時点の、定跡の読み込みの警告。2回目の `isready` では、エンジンが定跡の行を出力しない
    book_warning: Option<StartWarning>,
}

impl ReadyEngine {
    pub fn info(&self) -> &EngineInfo {
        &self.info
    }

    /// 送らなかった値、または変更して送った値の警告を返す。
    pub fn warnings(&self) -> &[StartWarning] {
        &self.warnings
    }

    /// 探索と、対局の終局の通知に使用する。
    pub fn usi(&self) -> &Usi {
        &self.usi
    }

    /// 終了だけを実行できる値を返す。
    pub fn killer(&self) -> Killer {
        self.usi.killer()
    }

    fn log_warnings(&self) {
        for warning in &self.warnings {
            log::info!(target: LOGT, "ready: not sent as saved: {warning:?}");
        }
    }

    /// プロセスを終了させて、終了を待つ。
    pub async fn end(self, how: Ending) {
        self.killer().end(how).await;
    }

    fn plan(&self, spec: &EngineSpec, origin: &Origin) -> OptionPlan {
        plan(&self.info, spec, origin, self.book_path_support)
    }

    /// 評価関数と定跡を読み込み直さないで、`spec` の設定に変更できるかどうかを返す。
    fn fits(&self, spec: &EngineSpec, origin: &Origin) -> bool {
        let loaded = |values| options::values_needing_restart(&self.info.options, values);
        self.usi.is_idle()
            && self.origin == *origin
            && loaded(&self.sent) == loaded(&self.plan(spec, origin).options)
    }

    /// `values` を送って、`usinewgame` までの手順を実行する。戻り値は、`readyok` までの `info string` の文である。
    async fn set_up(
        &self,
        values: &[SetOptionValue],
        deadline: Option<Instant>,
        ready_limit: Option<Duration>,
    ) -> Result<Vec<String>, EngineError> {
        options::validate(values)?;
        let texts = self.usi.prepare(values, deadline, ready_limit).await?;
        if let Some(deadline) = deadline {
            remaining(deadline, "usinewgame was sent")?;
        }
        self.usi.new_game().await?;
        Ok(texts)
    }
}

/// 起動した方法。実行ファイル、作業フォルダ、評価関数と定跡のパス、サイズ、更新時刻が同じ場合だけ、等しい
#[derive(Debug, Clone, PartialEq, Eq)]
struct Origin {
    path: String,
    work_dir: Option<String>,
    eval: Option<Stamp>,
    /// 送る評価関数のパス
    eval_target: Option<EvalTarget>,
    book: Option<(Stamp, bool)>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Stamp {
    path: String,
    /// フォルダであるかどうか、サイズ、更新時刻。確認できない場合は `None`
    meta: Option<(bool, u64, Option<SystemTime>)>,
}

impl Stamp {
    async fn read(path: &str, limit: Duration) -> Self {
        let meta = match tokio::time::timeout(limit, tokio::fs::metadata(path)).await {
            Ok(Ok(meta)) => Some((meta.is_dir(), meta.len(), meta.modified().ok())),
            Ok(Err(_)) | Err(_) => None,
        };
        Self {
            path: path.to_string(),
            meta,
        }
    }
}

impl Origin {
    /// ディスクを確認して作成する。`limit` は、1つのファイルを確認する時間の上限である。確認できない評価関数は、
    /// ファイルとして扱う。
    async fn read(spec: &EngineSpec, limit: Duration) -> Self {
        let started = Instant::now();
        let mut eval = None;
        let mut eval_target = None;
        if let Some(path) = &spec.eval_path {
            let stamp = Stamp::read(path, limit).await;
            eval_target = Some(match stamp.meta {
                Some((is_folder, _, _)) => {
                    let sent = prefer_ascii(path, limit.saturating_sub(started.elapsed())).await;
                    if is_folder {
                        EvalTarget::Folder(sent)
                    } else {
                        EvalTarget::File(sent)
                    }
                }
                None => EvalTarget::File(path.clone()),
            });
            eval = Some(stamp);
        }
        let book = match &spec.book {
            Some(book) => Some((Stamp::read(&book.path, limit).await, book.use_in_analysis)),
            None => None,
        };
        Self {
            path: spec.path.clone(),
            work_dir: spec.work_dir.clone(),
            eval,
            eval_target,
            book,
        }
    }
}

fn plan(
    info: &EngineInfo,
    spec: &EngineSpec,
    origin: &Origin,
    support: BookPathSupport,
) -> OptionPlan {
    let selection = Selection {
        values: spec.values.clone(),
        eval: origin.eval_target.clone(),
        book: spec.book.clone(),
        fixed: spec.purpose.fixed_values(),
    };
    options::plan(&info.options, &selection, support)
}

/// `Engines::put_for_analysis` で待機させたエンジンを、`Engines::take_back` で取得する値
#[derive(Debug)]
#[must_use = "`take_back` を呼び出さないと、エンジンが待機し続ける"]
pub struct Standby {
    ticket: u64,
}

/// `Engines::put_for_analysis` で待機させたエンジンを、対局が使用したことの通知
#[derive(Debug)]
pub struct UsedByGame(oneshot::Receiver<()>);

impl UsedByGame {
    /// 対局がエンジンを使用した場合に真を返す。待機したまま取得または終了した場合は偽を返す。
    pub async fn wait(self) -> bool {
        self.0.await.is_ok()
    }
}

#[derive(Debug)]
struct Waiting {
    ticket: u64,
    engine: ReadyEngine,
    /// `Engines::put_for_analysis` で待機させた場合だけ `Some` である
    analysis: Option<oneshot::Sender<()>>,
}

/// エンジンの準備と待機。複製した値は、待機しているエンジンを共有する
#[derive(Debug, Clone)]
pub struct Engines {
    shared: Arc<Shared>,
}

#[derive(Debug)]
struct Shared {
    processes: Arc<Processes>,
    waiting: Mutex<Vec<Waiting>>,
    tickets: AtomicU64,
    idle_limit: Duration,
}

impl Engines {
    /// 起動したプロセスを `processes` に記録する。
    pub fn new(processes: Arc<Processes>) -> Self {
        Self::with_idle_limit(processes, IDLE_LIMIT)
    }

    fn with_idle_limit(processes: Arc<Processes>, idle_limit: Duration) -> Self {
        Self {
            shared: Arc::new(Shared {
                processes,
                waiting: Mutex::new(Vec::new()),
                tickets: AtomicU64::new(0),
                idle_limit,
            }),
        }
    }

    /// `spec` のエンジンを、`usinewgame` までの手順が完了した状態で返す。
    ///
    /// `held`、待機しているエンジンの順に、プロセスを起動し直さないで使用できるエンジンを検索する。設定が異なる
    /// 場合は、設定を送り直す。ない場合と、送り直しに失敗した場合は、プロセスを起動する。使用しない `held` は
    /// 待機させる。
    ///
    /// `deadline` が `None` の場合は、`readyok` を待つ時間に上限がない。
    ///
    /// # エラー
    ///
    /// - `EngineError::InvalidState`: 送れない値がある
    /// - `EngineError::Timeout`: `deadline` を超えた、またはプロセスの起動か書き込みの上限を超えた
    /// - `EngineError::Cancelled`: `cancel` で取り消した。設定を送り直している途中のエンジンは、完了した後に待機
    ///   させる
    /// - その他: 起動と通信の失敗。起動したプロセスは終了させる
    pub async fn ready(
        &self,
        spec: &EngineSpec,
        held: Option<ReadyEngine>,
        deadline: Option<Instant>,
        cancel: &CancellationToken,
    ) -> Result<ReadyEngine, EngineError> {
        let prepared = async {
            spec.validate()?;
            let limit = match deadline {
                Some(at) => remaining(at, "the evaluation file was looked up")?,
                None => FILE_CHECK_TIMEOUT,
            };
            let reading = Origin::read(spec, limit.min(FILE_CHECK_TIMEOUT));
            or_cancelled(cancel, async { Ok(reading.await) }).await
        };
        let origin = prepared.await;
        let held = match (&origin, held) {
            (Ok(origin), Some(engine)) if engine.fits(spec, origin) => Some(engine),
            (_, Some(engine)) => {
                self.put_idle(engine).await;
                None
            }
            (_, None) => None,
        };
        let origin = origin?;
        if let Some(engine) = held.or_else(|| self.take_waiting(spec, &origin)) {
            match self.refit(engine, spec, &origin, deadline, cancel).await {
                Ok(engine) => return Ok(engine),
                Err(e) if cancel.is_cancelled() => return Err(e),
                Err(e) => {
                    log::warn!(target: LOGT, "ready: could not reuse; starting another: {e}");
                }
            }
        }
        let started = self.start(spec, origin, deadline, cancel).await;
        started.map_err(|e| {
            if cancel.is_cancelled() {
                cancelled()
            } else {
                e
            }
        })
    }

    fn take_waiting(&self, spec: &EngineSpec, origin: &Origin) -> Option<ReadyEngine> {
        let mut waiting = self.waiting();
        let find = |for_analysis: bool| {
            waiting
                .iter()
                .rposition(|w| w.analysis.is_some() == for_analysis && w.engine.fits(spec, origin))
        };
        let is_game = matches!(spec.purpose, Purpose::Game { .. });
        let at = find(false).or_else(|| is_game.then(|| find(true)).flatten())?;
        let taken = waiting.remove(at);
        drop(waiting);
        log::info!(target: LOGT, "ready: reusing a waiting engine for {:?}", spec.purpose);
        if let Some(analysis) = taken.analysis {
            let _ = analysis.send(());
        }
        Some(taken.engine)
    }

    /// `engine` に、`spec` で使用する設定を送る。変更がない場合は、何も送らない。
    async fn refit(
        &self,
        mut engine: ReadyEngine,
        spec: &EngineSpec,
        origin: &Origin,
        deadline: Option<Instant>,
        cancel: &CancellationToken,
    ) -> Result<ReadyEngine, EngineError> {
        let plan = engine.plan(spec, origin);
        let is_used_by_game = matches!(engine.purpose, Purpose::Game { .. });
        let is_same =
            engine.purpose == spec.purpose && !is_used_by_game && engine.sent == plan.options;
        engine.warnings = plan.warnings;
        engine.warnings.extend(engine.book_warning.clone());
        engine.log_warnings();
        if is_same {
            return Ok(engine);
        }
        let values = options::values_to_resend(&engine.info.options, &engine.sent, &plan.options);
        engine.purpose = spec.purpose;
        engine.sent = plan.options;
        let mut refitting = tokio::spawn(async move {
            match engine.set_up(&values, deadline, None).await {
                Ok(_) => Ok(engine),
                Err(e) => {
                    engine.end(Ending::Kill).await;
                    Err(e)
                }
            }
        });
        tokio::select! {
            biased;
            _ = cancel.cancelled() => {}
            refitted = &mut refitting => {
                return refitted.unwrap_or_else(|e| {
                    Err(EngineError::InvalidState(format!("the refit did not finish: {e}")))
                });
            }
        }
        let engines = self.clone();
        tokio::spawn(async move {
            if let Ok(Ok(engine)) = refitting.await {
                engines.put_idle(engine).await;
            }
        });
        Err(cancelled())
    }

    async fn start(
        &self,
        spec: &EngineSpec,
        origin: Origin,
        deadline: Option<Instant>,
        cancel: &CancellationToken,
    ) -> Result<ReadyEngine, EngineError> {
        let (usi, info) = self
            .identify(&spec.path, spec.work_dir.as_deref(), deadline, cancel)
            .await?;
        let mut engine = ReadyEngine {
            usi,
            info,
            origin,
            purpose: spec.purpose,
            sent: Vec::new(),
            warnings: Vec::new(),
            book_path_support: BookPathSupport::Unchecked,
            book_warning: None,
        };
        let set_up = or_cancelled(cancel, async {
            engine.book_path_support = check_book_path(&engine, spec, deadline).await?;
            let plan = engine.plan(spec, &engine.origin);
            let ready_limit = deadline.map(|_| READY_TIMEOUT);
            let texts = engine.set_up(&plan.options, deadline, ready_limit).await?;
            Ok((plan, texts))
        });
        let (plan, texts) = match set_up.await {
            Ok(set_up) => set_up,
            Err(e) => {
                engine.end(Ending::Quit).await;
                return Err(e);
            }
        };
        engine.book_warning = plan.sent_book.and_then(|book| book.load_warning(&texts));
        engine.sent = plan.options;
        engine.warnings = plan.warnings;
        engine.warnings.extend(engine.book_warning.clone());
        engine.log_warnings();
        Ok(engine)
    }

    /// `path` のプロセスを起動して、`usiok` を待つ。失敗した場合は、プロセスを終了させる。
    async fn identify(
        &self,
        path: &str,
        work_dir: Option<&str>,
        deadline: Option<Instant>,
        cancel: &CancellationToken,
    ) -> Result<(Usi, EngineInfo), EngineError> {
        let left = deadline
            .map(|at| remaining(at, "the engine started"))
            .transpose()?
            .unwrap_or(SPAWN_TIMEOUT + USI_OK_TIMEOUT);
        let for_spawn = SPAWN_TIMEOUT.min(left);
        let for_usiok = USI_OK_TIMEOUT.min(left - for_spawn);
        if for_usiok.is_zero() {
            return Err(no_time_for_usiok());
        }
        let processes = &self.shared.processes;
        let (process, pipes) = processes.start(path, work_dir, for_spawn, cancel).await?;
        let usi = Usi::attach(process, pipes);
        match or_cancelled(cancel, usi.identify(for_usiok)).await {
            Ok(info) => {
                log::info!(target: LOGT, "{}", identified_line(&info.name));
                Ok((usi, info))
            }
            Err(e) => {
                usi.killer().end(Ending::Kill).await;
                // `USI_OK_TIMEOUT` より短い時間しか待っていない場合は、USI エンジンではないと判定できない。
                let is_cut_short = for_usiok < USI_OK_TIMEOUT
                    && matches!(&e, EngineError::StartupFailed(detail)
                        if matches!(detail.reason, StartupReason::NoUsiOk { .. }));
                Err(if is_cut_short { no_time_for_usiok() } else { e })
            }
        }
    }

    /// `path` のエンジンを起動して、エンジンの情報を取得する。プロセスは、戻る前に終了させる。
    ///
    /// # エラー
    ///
    /// 起動の失敗、`usiok` までの失敗、`cancel` による取り消しを返す。
    pub async fn inspect(
        &self,
        path: &Path,
        cancel: &CancellationToken,
    ) -> Result<EngineInfo, EngineError> {
        let path = path.to_string_lossy();
        let (usi, info) = self.identify(&path, None, None, cancel).await?;
        usi.killer().end(Ending::Quit).await;
        Ok(info)
    }

    /// `engine` を、検討の次の探索まで待機させる。対局は、待機しているエンジンを使用できる。
    pub fn put_for_analysis(&self, engine: ReadyEngine) -> (Standby, UsedByGame) {
        let (sender, used) = oneshot::channel();
        let ticket = self.add(engine, Some(sender));
        (Standby { ticket }, UsedByGame(used))
    }

    /// `put_for_analysis` で待機させたエンジンを取得する。対局が使用した場合は `None` を返す。
    ///
    /// 待機している間に終了したエンジンも返す。
    pub fn take_back(&self, standby: Standby) -> Option<ReadyEngine> {
        self.remove(standby.ticket)
    }

    /// `engine` を、次に使用するまで待機させる。全部の機能が使用できる。60秒の間使用しない場合と、3つ目を待機
    /// させた場合は終了させる。
    ///
    /// 探索しているエンジンと、終了したエンジンは、待機させないで終了させる。
    pub async fn put_idle(&self, engine: ReadyEngine) {
        if !engine.usi.is_idle() {
            log::info!(target: LOGT, "put_idle: not idle; ending it");
            engine.end(Ending::Quit).await;
            return;
        }
        let ticket = self.add(engine, None);
        let engines = self.clone();
        tokio::spawn(async move {
            tokio::time::sleep(engines.shared.idle_limit).await;
            if let Some(engine) = engines.remove(ticket) {
                log::info!(target: LOGT, "put_idle: unused for the limit; ending it");
                engine.end(Ending::Quit).await;
            }
        });
        for engine in self.take_surplus() {
            log::info!(target: LOGT, "put_idle: ended or over the limit; ending it");
            engine.end(Ending::Quit).await;
        }
    }

    /// 終了したエンジンと、`MAX_IDLE` を超えたエンジンを、待機から除外して返す。
    fn take_surplus(&self) -> Vec<ReadyEngine> {
        let mut waiting = self.waiting();
        let (mut kept, idle): (Vec<_>, Vec<_>) =
            waiting.drain(..).partition(|w| w.analysis.is_some());
        let (mut idle, mut surplus): (Vec<_>, Vec<_>) =
            idle.into_iter().partition(|w| w.engine.usi.is_idle());
        let over = idle.len().saturating_sub(MAX_IDLE);
        surplus.extend(idle.drain(..over));
        kept.extend(idle);
        *waiting = kept;
        drop(waiting);
        surplus.into_iter().map(|w| w.engine).collect()
    }

    fn add(&self, engine: ReadyEngine, analysis: Option<oneshot::Sender<()>>) -> u64 {
        let ticket = self.shared.tickets.fetch_add(1, Ordering::Relaxed);
        self.waiting().push(Waiting {
            ticket,
            engine,
            analysis,
        });
        ticket
    }

    fn remove(&self, ticket: u64) -> Option<ReadyEngine> {
        let mut waiting = self.waiting();
        let at = waiting.iter().position(|w| w.ticket == ticket)?;
        Some(waiting.remove(at).engine)
    }

    fn waiting(&self) -> MutexGuard<'_, Vec<Waiting>> {
        self.shared
            .waiting
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }
}

/// 定跡のパスを、選択肢にない値として受け付けるかどうかを確認する。確認が不要な場合は `Unchecked` を返す。
///
/// `Accepts` は、拒否の行がなかったことだけを示す。値を破棄しても何も返さないエンジンも該当するので、定跡を
/// 送った後に `SentBook::load_warning` で確認する。
async fn check_book_path(
    engine: &ReadyEngine,
    spec: &EngineSpec,
    deadline: Option<Instant>,
) -> Result<BookPathSupport, EngineError> {
    let declared = &engine.info.options;
    let Some(name) = options::book_option_to_check(declared, spec.book.as_ref()) else {
        return Ok(BookPathSupport::Unchecked);
    };
    let limit = match deadline {
        Some(at) => remaining(at, "the book path was checked")?.min(BOOK_PATH_CHECK_LIMIT),
        None => BOOK_PATH_CHECK_LIMIT,
    };
    let missing = std::env::temp_dir().join(format!(
        "obs-shogi-no-such-book-{}-{}.db",
        std::process::id(),
        uuid::Uuid::new_v4()
    ));
    let value = option(&name, &missing.to_string_lossy());
    Ok(match engine.usi.check_value(&value, limit).await? {
        Some(texts) if texts.iter().any(|text| rejects_value(text)) => BookPathSupport::Rejects,
        Some(_) => BookPathSupport::Accepts,
        None => {
            log::warn!(target: LOGT, "start: no answer to the check of `{name}` in {limit:?}");
            BookPathSupport::NoAnswer
        }
    })
}

// やねうら王 V9.00 は、選択肢にない値を受信すると、`info string Error! : combo value not found, …` の
// 形式の行を返す。
fn rejects_value(text: &str) -> bool {
    text.to_ascii_lowercase().contains("value not found")
}

async fn or_cancelled<T>(
    cancel: &CancellationToken,
    work: impl Future<Output = Result<T, EngineError>>,
) -> Result<T, EngineError> {
    tokio::select! {
        biased;
        _ = cancel.cancelled() => Err(cancelled()),
        done = work => done,
    }
}

fn cancelled() -> EngineError {
    EngineError::Cancelled("the engine start was cancelled".to_string())
}

fn no_time_for_usiok() -> EngineError {
    EngineError::Timeout(format!("{TIMED_OUT} before the engine said usiok"))
}

fn identified_line(name: &str) -> String {
    format!("start: usiok name='{}'", shown(name, MAX_SUMMARY_LEN))
}

fn option(name: &str, value: &str) -> SetOptionValue {
    SetOptionValue {
        name: name.to_string(),
        value: value.to_string(),
    }
}

#[cfg(unix)]
#[cfg(test)]
pub mod script {
    //! 1つのフォルダに置いた、テスト用のエンジンの実行ファイルと、そのエンジンを準備する `Engines`。

    use std::path::PathBuf;

    use test_support::dir::temp_dir;

    use super::*;
    use crate::engine::process::script::{place_script, sent_lines, usi_body};

    pub const LONG: Duration = Duration::from_secs(10);

    /// 値の種類が異なるオプションを返す、`usi` の分岐
    pub const DECLARES: &str = "usi) echo 'id name T'
      echo 'option name Threads type spin default 4 min 1 max 1024'
      echo 'option name MultiPV type spin default 1 min 1 max 600'
      echo 'option name ConsiderationMode type check default false'
      echo 'option name EvalFile type filename default eval/nn.bin'
      echo usiok;;";

    pub struct ScriptEngine {
        pub dir: PathBuf,
        pub path: String,
        pub processes: Arc<Processes>,
        pub engines: Engines,
    }

    impl ScriptEngine {
        /// `cases` は、受信した行ごとの応答を定義する `case` の分岐である。
        pub async fn new(tag: &str, cases: &str) -> Self {
            Self::with_idle_limit(tag, cases, IDLE_LIMIT).await
        }

        pub async fn with_idle_limit(tag: &str, cases: &str, limit: Duration) -> Self {
            let dir = temp_dir(tag);
            let path = place_script(&dir, "engine.sh", &usi_body(cases)).await;
            // 起動できることの確認でエンジンが作成した記録を、テストの記録に含めない。
            let _ = std::fs::remove_file(dir.join("sent.log"));
            let processes = Arc::new(Processes::new());
            Self {
                path: path.to_str().expect("パス").to_string(),
                engines: Engines::with_idle_limit(Arc::clone(&processes), limit),
                processes,
                dir,
            }
        }

        pub fn spec(&self, purpose: Purpose, values: &[(&str, &str)]) -> EngineSpec {
            EngineSpec {
                path: self.path.clone(),
                work_dir: None,
                values: values
                    .iter()
                    .map(|(name, value)| option(name, value))
                    .collect(),
                eval_path: None,
                book: None,
                purpose,
            }
        }

        pub async fn ready(&self, spec: &EngineSpec) -> ReadyEngine {
            self.try_ready(spec).await.expect("準備できない")
        }

        pub async fn try_ready(&self, spec: &EngineSpec) -> Result<ReadyEngine, EngineError> {
            self.engines
                .ready(spec, None, None, &CancellationToken::new())
                .await
        }

        pub fn sent(&self) -> Vec<String> {
            sent_lines(&self.dir)
        }

        pub fn count(&self, line: &str) -> usize {
            self.sent().iter().filter(|sent| *sent == line).count()
        }

        /// 起動したプロセスの数を返す。
        pub fn starts(&self) -> usize {
            self.count("usi")
        }
    }

    impl Drop for ScriptEngine {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    pub async fn until(what: &str, done: impl Fn() -> bool) {
        let started = Instant::now();
        while !done() {
            assert!(started.elapsed() < LONG, "{what}");
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    }
}

#[cfg(unix)]
#[cfg(test)]
mod tests {
    use super::script::{until, ScriptEngine, DECLARES, LONG};
    use super::*;

    const SHORT: Duration = Duration::from_millis(200);
    const GAME: Purpose = Purpose::Game { ponder: false };

    #[tokio::test]
    async fn a_start_sends_the_plan_and_reports_what_it_did_not_send() {
        let engine = ScriptEngine::new("engines-start", DECLARES).await;
        let eval = engine.dir.join("model.bin");
        std::fs::write(&eval, "eval").expect("書けない");
        let eval = eval.to_str().expect("パス").to_string();
        let mut spec = engine.spec(Purpose::Analysis, &[("Unknown", "1"), ("Threads", "2")]);
        spec.eval_path = Some(eval.clone());
        let ready = engine.ready(&spec).await;
        assert_eq!(ready.info().name, "T");
        assert_eq!(
            ready.warnings(),
            [StartWarning::NotDeclared {
                name: "Unknown".to_string()
            }]
        );
        until("usinewgame", || engine.count("usinewgame") == 1).await;
        let sent = engine.sent();
        assert_eq!(sent.first().map(String::as_str), Some("usi"));
        assert_eq!(sent[sent.len() - 2..], ["isready", "usinewgame"]);
        let mut options = sent[1..sent.len() - 2].to_vec();
        options.sort();
        assert_eq!(
            options,
            [
                "setoption name ConsiderationMode value true".to_string(),
                format!("setoption name EvalFile value {eval}"),
                "setoption name Threads value 2".to_string(),
            ]
        );
    }

    #[tokio::test]
    async fn the_book_path_goes_only_to_an_engine_that_takes_it() {
        let rejected = include_str!("../../tests/fixtures/usi/yaneuraou-book-lines.txt")
            .lines()
            .find(|line| line.contains("value not found"))
            .expect("拒否の行");
        let usi = "usi) echo 'id name T'
          echo 'option name BookFile type combo default no_book var no_book var standard_book.db'
          echo 'option name BookDir type string default book'; echo usiok;;";
        let file = || "mybook.db".to_string();
        let cases = [
            (
                format!("setoption*no-such-book*) cat rejected.txt;;\n{usi}"),
                false,
                vec![StartWarning::BookNameNotInVars { file: file() }],
            ),
            (
                format!(
                    "isready) echo \"info string read book file : $PWD/mybook.db\"; echo readyok;;\n{usi}"
                ),
                true,
                vec![],
            ),
            (
                format!(
                    "isready) echo \"info string Error! : can't read file : $PWD/mybook.db\"; echo readyok;;\n{usi}"
                ),
                true,
                vec![StartWarning::BookNotLoaded { file: file() }],
            ),
            (
                usi.to_string(),
                true,
                vec![StartWarning::BookLoadUnconfirmed { file: file() }],
            ),
        ];
        for (at, (cases, is_sent, warnings)) in cases.into_iter().enumerate() {
            let engine = ScriptEngine::new(&format!("engines-book-{at}"), &cases).await;
            std::fs::write(engine.dir.join("rejected.txt"), format!("{rejected}\n"))
                .expect("書けない");
            let dir = std::fs::canonicalize(&engine.dir).expect("解決できない");
            let book = dir.join("mybook.db").to_string_lossy().to_string();
            let mut spec = engine.spec(Purpose::Analysis, &[]);
            spec.book = Some(BookChoice {
                path: book.clone(),
                use_in_analysis: true,
            });
            let ready = engine.ready(&spec).await;
            assert_eq!(ready.warnings(), warnings, "{at}");
            let line = format!("setoption name BookFile value {book}");
            assert_eq!(
                engine.count(&line) == 1,
                is_sent,
                "{at}: {:?}",
                engine.sent()
            );
            assert_eq!(engine.count("usi"), 2, "{at}: 確認は1回");

            // 使用し直した場合も、起動した時点の定跡の警告を返す。
            engine.engines.put_idle(ready).await;
            let mut again = spec.clone();
            again.purpose = Purpose::Mate;
            let ready = engine.ready(&again).await;
            assert_eq!(ready.warnings(), warnings, "{at}: 2回目");
            assert_eq!(engine.count("usi"), 2, "{at}: 起動し直した");
        }
    }

    #[tokio::test]
    async fn an_engine_that_ignores_the_book_check_starts_without_the_book() {
        let engine = ScriptEngine::new(
            "engines-book-silent",
            "setoption*no-such-book*) touch checking;;
             usi) if [ -e checking ]; then rm checking; else echo 'id name T'
               echo 'option name BookFile type combo default no_book var no_book'
               echo 'option name BookDir type string default book'; echo usiok; fi;;",
        )
        .await;
        let mut spec = engine.spec(Purpose::Analysis, &[]);
        spec.book = Some(BookChoice {
            path: "/ai/mybook.db".to_string(),
            use_in_analysis: true,
        });
        let ready = engine.ready(&spec).await;
        let file = "mybook.db".to_string();
        let expected = [StartWarning::BookPathCheckTimedOut { file }];
        assert_eq!(ready.warnings(), expected);
        assert_eq!(engine.count("setoption name BookFile value no_book"), 1);
    }

    #[test]
    fn only_the_refusal_of_a_real_engine_is_a_refusal() {
        let lines: Vec<bool> = include_str!("../../tests/fixtures/usi/yaneuraou-book-lines.txt")
            .lines()
            .filter(|line| line.starts_with("info string"))
            .map(rejects_value)
            .collect();
        assert_eq!(lines.iter().filter(|rejects| **rejects).count(), 1);
        assert!(lines[0] && lines.len() > 5);
    }

    #[tokio::test]
    async fn a_failure_during_the_book_check_ends_the_process() {
        let engine = ScriptEngine::new(
            "engines-book-dies",
            "setoption*) echo boom >&2; exit 1;;
             usi) echo 'id name T'
               echo 'option name BookFile type combo default no_book var no_book'
               echo 'option name BookDir type string default book'; echo usiok;;",
        )
        .await;
        let mut spec = engine.spec(Purpose::Analysis, &[]);
        spec.book = Some(BookChoice {
            path: "/ai/mybook.db".to_string(),
            use_in_analysis: true,
        });
        let error = engine.try_ready(&spec).await.expect_err("終了した");
        assert!(error.to_string().contains("boom"), "{error}");
        until("プロセス", || engine.processes.count() == 0).await;
    }

    #[tokio::test]
    async fn a_waiting_engine_is_used_once_and_only_if_it_loaded_the_same_files() {
        let engine = ScriptEngine::new("engines-reuse", DECLARES).await;
        let eval = engine.dir.join("nn.bin");
        std::fs::write(&eval, "old").expect("書けない");
        let mut spec = engine.spec(Purpose::Mate, &[("MultiPV", "3")]);
        spec.eval_path = eval.to_str().map(str::to_string);

        let ready = engine.ready(&spec).await;
        engine.engines.put_idle(ready).await;
        let ready = engine.ready(&spec).await;
        assert_eq!(engine.starts(), 1, "同じ設定で起動し直した");
        let other = engine.ready(&spec).await;
        assert_eq!(engine.starts(), 2, "使用中のプロセスを渡した");
        drop(other);
        engine.engines.put_idle(ready).await;

        let mut without_eval = spec.clone();
        without_eval.eval_path = None;
        drop(engine.ready(&without_eval).await);
        assert_eq!(engine.starts(), 3, "評価関数が異なる");

        let mut elsewhere = spec.clone();
        elsewhere.work_dir = Some("/".to_string());
        drop(engine.ready(&elsewhere).await);
        assert_eq!(engine.starts(), 4, "作業フォルダが異なる");

        let mut other_value = spec.clone();
        other_value.values = vec![option("MultiPV", "5")];
        let ready = engine.ready(&other_value).await;
        assert_eq!(engine.starts(), 4, "`MultiPV` だけが異なる");
        engine.engines.put_idle(ready).await;

        std::fs::write(&eval, "replaced").expect("書けない");
        drop(engine.ready(&spec).await);
        assert_eq!(engine.starts(), 5, "評価関数のファイルを置き換えた");
    }

    #[tokio::test]
    async fn a_used_engine_is_set_as_if_it_had_just_started() {
        let engine = ScriptEngine::new("engines-refit", DECLARES).await;
        let considering = ("ConsiderationMode", "true");
        type Step<'a> = (Purpose, &'a [(&'a str, &'a str)], &'a [&'a str]);
        let steps: [Step; 5] = [
            (Purpose::Mate, &[("MultiPV", "3"), considering], &[]),
            (
                Purpose::Mate,
                &[("MultiPV", "5"), considering],
                &[
                    "setoption name MultiPV value 5",
                    "setoption name ConsiderationMode value true",
                    "isready",
                    "usinewgame",
                ],
            ),
            // 用途が異なると、固定する値が変わる。
            (
                GAME,
                &[],
                &[
                    "setoption name ConsiderationMode value false",
                    "setoption name MultiPV value 1",
                    "isready",
                    "usinewgame",
                ],
            ),
            // 対局で使用したエンジンには、値が同じでも送り直す。
            (
                GAME,
                &[],
                &["setoption name MultiPV value 1", "isready", "usinewgame"],
            ),
            (
                Purpose::Analysis,
                &[],
                &[
                    "setoption name MultiPV value 1",
                    "setoption name ConsiderationMode value true",
                    "isready",
                    "usinewgame",
                ],
            ),
        ];
        let first = engine.spec(Purpose::Mate, &[("MultiPV", "3"), considering]);
        let ready = engine.ready(&first).await;
        until("usinewgame", || engine.count("usinewgame") == 1).await;
        engine.engines.put_idle(ready).await;
        for (purpose, values, expected) in steps {
            let before = engine.sent().len();
            let ready = engine.ready(&engine.spec(purpose, values)).await;
            until("送った行", || {
                engine.sent().len() >= before + expected.len()
            })
            .await;
            assert_eq!(engine.sent()[before..], *expected, "{purpose:?}");
            engine.engines.put_idle(ready).await;
        }
        assert_eq!(engine.starts(), 1);
    }

    #[tokio::test]
    async fn a_held_engine_is_used_first_and_waits_if_it_does_not_fit() {
        let engine = ScriptEngine::new("engines-held", DECLARES).await;
        let cancel = CancellationToken::new();
        let first = engine.spec(Purpose::Analysis, &[("Threads", "1")]);
        let mut second = first.clone();
        second.work_dir = Some("/".to_string());
        let held = engine.ready(&first).await;
        let held = engine
            .engines
            .ready(&first, Some(held), None, &cancel)
            .await;
        let held = held.expect("保持したエンジン");
        assert_eq!(engine.starts(), 1);
        let held = engine
            .engines
            .ready(&second, Some(held), None, &cancel)
            .await;
        assert_eq!((engine.starts(), engine.processes.count()), (2, 2));
        let held = engine.engines.ready(&first, held.ok(), None, &cancel).await;
        assert!(held.is_ok());
        assert_eq!((engine.starts(), engine.processes.count()), (2, 2));

        // 送れない値は、保持しているエンジンも終了させない。
        let refused = engine.spec(Purpose::Analysis, &[("Threads", "1\nquit")]);
        let refused = engine
            .engines
            .ready(&refused, held.ok(), None, &cancel)
            .await;
        assert!(matches!(refused, Err(EngineError::InvalidState(_))));
        assert_eq!((engine.starts(), engine.processes.count()), (2, 2));
    }

    #[tokio::test]
    async fn using_the_held_engine_does_not_end_the_waiting_ones() {
        let engine = ScriptEngine::new("engines-held-full", DECLARES).await;
        let spec = engine.spec(Purpose::Analysis, &[]);
        let mut engines = Vec::new();
        for _ in 0..=MAX_IDLE {
            engines.push(engine.ready(&spec).await);
        }
        let held = engines.pop();
        for waiting in engines {
            engine.engines.put_idle(waiting).await;
        }
        let cancel = CancellationToken::new();
        let used = engine.engines.ready(&spec, held, None, &cancel).await;
        assert!(used.is_ok());
        assert_eq!(engine.processes.count(), MAX_IDLE + 1);
    }

    #[tokio::test]
    async fn waiting_is_limited_in_number_and_time() {
        let engine = ScriptEngine::with_idle_limit("engines-idle", "", SHORT * 5).await;
        let mut waiting = Vec::new();
        for dir in ["/", "/usr", "/tmp"] {
            let mut spec = engine.spec(Purpose::Mate, &[]);
            spec.work_dir = Some(dir.to_string());
            waiting.push((engine.ready(&spec).await, spec));
        }
        let mut specs = Vec::new();
        for (ready, spec) in waiting {
            engine.engines.put_idle(ready).await;
            specs.push(spec);
        }
        assert_eq!(engine.processes.count(), 2, "3つ目を待機させた");
        drop(engine.ready(&specs[2]).await);
        assert_eq!(engine.starts(), 3, "後に待機させたエンジンが残る");
        until("上限の時間", || engine.processes.count() == 0).await;
        assert_eq!(engine.count("quit"), 2);
        drop(engine.ready(&specs[1]).await);
        assert_eq!(engine.starts(), 4);
    }

    #[tokio::test]
    async fn an_engine_that_ended_or_still_searches_is_not_kept() {
        let engine = ScriptEngine::new("engines-ended", "stop) ;;").await;
        let spec = engine.spec(Purpose::Mate, &[]);
        let ready = engine.ready(&spec).await;
        let killer = ready.killer();
        engine.engines.put_idle(ready).await;
        killer.end(Ending::Kill).await;
        let ready = engine.ready(&spec).await;
        assert_eq!(engine.starts(), 2);

        let position = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
        let go = oxshogi_usi::GoParams {
            infinite: true,
            ..Default::default()
        };
        ready.usi().search(position, go).await.expect("go");
        engine.engines.put_idle(ready).await;
        assert_eq!(engine.processes.count(), 0);
    }

    #[tokio::test]
    async fn only_a_game_uses_the_engine_that_waits_for_the_analysis() {
        let engine = ScriptEngine::new("engines-standby", DECLARES).await;
        let analysis = engine.spec(Purpose::Analysis, &[]);
        let ready = engine.ready(&analysis).await;
        let (standby, used) = engine.engines.put_for_analysis(ready);
        drop(engine.ready(&engine.spec(Purpose::Mate, &[])).await);
        drop(engine.ready(&analysis).await);
        assert_eq!(engine.starts(), 3);
        let back = engine.engines.take_back(standby).expect("待機している");
        assert!(!used.wait().await);

        let (standby, used) = engine.engines.put_for_analysis(back);
        let game = engine.ready(&engine.spec(GAME, &[])).await;
        assert_eq!(engine.starts(), 3, "検討のエンジンを使用しなかった");
        assert!(used.wait().await);
        assert!(engine.engines.take_back(standby).is_none());
        assert!(!game.usi().has_ended());
    }

    #[tokio::test]
    async fn a_cancelled_start_leaves_no_process() {
        for (tag, cases) in [("usiok", "usi) ;;"), ("readyok", "isready) ;;")] {
            let engine = ScriptEngine::new(&format!("engines-cancel-{tag}"), cases).await;
            let spec = engine.spec(Purpose::Analysis, &[]);
            let cancel = CancellationToken::new();
            let (ready, ()) =
                tokio::join!(engine.engines.ready(&spec, None, None, &cancel), async {
                    let last = if tag == "usiok" { "usi" } else { "isready" };
                    until(tag, || engine.count(last) == 1).await;
                    cancel.cancel();
                });
            assert!(matches!(ready, Err(EngineError::Cancelled(_))), "{tag}");
            assert_eq!(engine.processes.count(), 0, "{tag}");
        }
    }

    #[tokio::test]
    async fn an_engine_waits_after_its_resend_was_cancelled() {
        let slow = "isready) sleep 0.3; echo readyok;;";
        let engine = ScriptEngine::new("engines-cancel-refit", slow).await;
        let ready = engine.ready(&engine.spec(Purpose::Mate, &[])).await;
        engine.engines.put_idle(ready).await;
        let spec = engine.spec(Purpose::Analysis, &[]);
        let cancel = CancellationToken::new();
        let (ready, ()) = tokio::join!(engine.engines.ready(&spec, None, None, &cancel), async {
            until("isready", || engine.count("isready") == 2).await;
            cancel.cancel();
        });
        assert!(matches!(ready, Err(EngineError::Cancelled(_))));
        assert_eq!(engine.processes.count(), 1);
        until("待機", || engine.engines.waiting().len() == 1).await;
        engine.ready(&spec).await;
        assert_eq!(engine.starts(), 1);
    }

    #[tokio::test]
    async fn an_engine_that_fails_the_resend_is_replaced() {
        let once = "isready) if [ -e used ]; then rm used; exit 1; fi; touch used; echo readyok;;";
        let engine = ScriptEngine::new("engines-refit-fails", once).await;
        let ready = engine.ready(&engine.spec(Purpose::Mate, &[])).await;
        engine.engines.put_idle(ready).await;
        engine.ready(&engine.spec(Purpose::Analysis, &[])).await;
        assert_eq!(engine.starts(), 2);
    }

    #[tokio::test]
    async fn the_deadline_covers_the_steps_before_the_options() {
        let ready_by = async |cases: &str, limit: Duration| {
            let engine = ScriptEngine::new("engines-deadline", cases).await;
            let spec = engine.spec(GAME, &[]);
            let deadline = Some(Instant::now() + limit);
            let cancel = CancellationToken::new();
            let ready = engine.engines.ready(&spec, None, deadline, &cancel).await;
            let error = ready.expect_err("間に合った");
            until("プロセス", || engine.processes.count() == 0).await;
            error
        };
        let timed_out = async |cases: &str, limit: Duration| {
            let error = ready_by(cases, limit).await;
            assert!(matches!(error, EngineError::Timeout(_)), "{error}");
            error.to_text()
        };
        let spent = timed_out("", Duration::ZERO).await;
        assert_eq!(spent, "timed out before the evaluation file was looked up");
        // 待つ時間が短いので、USI エンジンではないとは判定しない。
        let asked = Instant::now();
        let unnamed = timed_out("usi) ;;", SPAWN_TIMEOUT + SHORT).await;
        assert_eq!(unnamed, "timed out before the engine said usiok");
        assert!(asked.elapsed() < SPAWN_TIMEOUT, "期限の後も待った");
        let exited = ready_by("usi) exit 1;;", SPAWN_TIMEOUT + LONG).await;
        assert!(!matches!(exited, EngineError::Timeout(_)), "{exited}");
    }

    #[tokio::test]
    async fn inspecting_ends_the_process_before_it_returns() {
        let engine = ScriptEngine::new("engines-inspect", DECLARES).await;
        let cancel = CancellationToken::new();
        let info = engine
            .engines
            .inspect(Path::new(&engine.path), &cancel)
            .await;
        assert_eq!(info.expect("情報").options.len(), 4);
        assert_eq!(engine.processes.count(), 0);
        assert_eq!(engine.sent(), ["usi", "quit"]);
    }

    #[test]
    fn the_name_in_the_log_is_one_bounded_line() {
        let line = identified_line(&format!("a\n{}", "\u{10ffff}".repeat(50_000)));
        assert!(line.len() <= crate::engine::logging::MAX_LINE_BYTES);
        assert!(!line.contains('\n'));
        let usual = "YaneuraOu NNUE 9.00 64ZEN2";
        assert_eq!(
            identified_line(usual),
            format!("start: usiok name='{usual}'")
        );
    }

    #[test]
    fn the_application_keeps_its_limits() {
        assert_eq!(IDLE_LIMIT, Duration::from_secs(60));
        assert_eq!(BOOK_PATH_CHECK_LIMIT, Duration::from_secs(5));
        assert!(LONG > BOOK_PATH_CHECK_LIMIT);
    }
}

#[cfg(windows)]
#[cfg(test)]
mod on_windows {
    use super::*;
    use crate::engine::ascii_path::windows_japanese_eval::Fixture;

    #[tokio::test]
    async fn an_eval_in_a_japanese_folder_is_sent_by_its_short_name_on_windows() {
        let fixture = Fixture::new("engines-origin-ascii");
        let spec = EngineSpec {
            path: "engine.exe".to_string(),
            work_dir: None,
            values: Vec::new(),
            eval_path: Some(fixture.dir()),
            book: None,
            purpose: Purpose::Analysis,
        };
        let origin = Origin::read(&spec, Duration::from_secs(5)).await;
        match origin.eval_target {
            Some(EvalTarget::Folder(sent)) => assert!(sent.is_ascii(), "{sent}"),
            other => panic!("フォルダとして送らない: {other:?}"),
        }
    }
}
