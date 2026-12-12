//! 検討に使うエンジン1本がどれかを決め、その上で探索を回す。
//!
//! 起動は要求の番号（`Request`）で順序を持ち、新しい要求が来たら前の起動を取り消す。
//! 起こして設定を送る手順そのものは `analysis_start` が持つ。
//! 探索の結果をどこへ流すかと、席を誰に配るかは知らない（`bridge`）。

use crate::engine::candidates::{apply_info_params, depth_of_rank, UpdatePacer, UPDATE_INTERVAL};

use super::analysis_start::{self, cancelled_start, validate_input, StartInput, EVAL_STAT_TIMEOUT};
use super::binding;
use super::pool::{Applied, EnginePool, Origin, Parked, Role};
use super::protocol::search::{LateAnswer, MateAnswer, Search, SearchLine, StopAnswer};
use super::protocol::{contains_usi_breaking_char, EngineEndWatch, UsiProtocol};
use super::registry::{EngineId, EngineProcess, EngineRegistry};
use super::types::*;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{mpsc, oneshot, watch, Mutex, RwLock};
use tokio_util::sync::CancellationToken;
use usi::ThinkParams;

const LOGT: &str = "obs_shogi::engine::analyzer";

/// 考慮時間が尽きてから `bestmove` を待つ猶予。
///
/// **`byoyomi` と同じ締切で待たない。** エンジンは指定した時間だけ考えてから
/// `bestmove` を書くので、同じ締切だと必ず先にこちらが折れる。
/// そのときの `Timeout` は「エンジンが遅い」ではなく「待ち方が短い」でしかない。
const BESTMOVE_GRACE: Duration = Duration::from_secs(3);

/// `stop` を撃ってから `bestmove` を待つ上限。
///
/// 超えたら席は返すが、**答えが来るまで次の `position` と `go` を通さない**
/// （`EngineAnalyzer::unanswered`）。探索中のエンジンへ重ねると、やねうら王は `stop` にも
/// `quit` にも答えなくなる（`research/engines/usi-measurements.md`）。
///
/// **対局側の `game::search::SEARCH_STOP_GRACE` とは別物。** 値も違う（あちらは5秒）。
/// 同じ綴りにすると `grep` で2つ当たり、doc がどちらを指すのか読み手に分からない。
/// あちらは捨てる `bestmove` を待つ猶予で、`SETTLE_TIMEOUT` との大小が
/// `the_watchdogs_are_ordered` に固定してある。こちらは誰とも突き合わせていない。
const ANALYSIS_STOP_GRACE: Duration = Duration::from_secs(3);

/// 深度を決めた検討に掛ける考慮時間。
///
/// **`go depth` は送っていない。** `usi 0.6` の `ThinkParams` が組めるのは
/// `ponder` / `btime` / `wtime` / `byoyomi` / `binc` / `winc` / `infinite` / `mate` で、
/// 深度を載せる手段が無い。深度の打ち切りは `info depth` を見てこちらから
/// `stop` を撃つ側（`reached_depth`）が持つ。
///
/// この定数はその見張りが空振りしたときの時間側の打ち切り。**届かないまま
/// ここに当たることがある**ので、届いたかは呼び出し側へ返す（→ `DepthOutcome`）。
const DEPTH_ANALYSIS_BUDGET: Duration = Duration::from_secs(60);

/// 1回の検討に許す考慮時間の上限。
///
/// 上限が無いと、`analyze_with_time` は席を握ったまま何時間でも戻らない。
/// 席が空かない間は**検討の入口が全部断られる**（→ `bridge::take_session`）。
///
/// 対局は止まらない。あちらは `GameManager` が別のプロセスを起こすので、
/// 検討の席を一度も見ない。
pub const MAX_THINK_TIME: Duration = Duration::from_secs(600);

/// 無限の検討のストリームが流すもの。
///
/// **結果と終わり方を1本の列で運ぶ。** 終わり方を別の経路で知らせると、最後の結果との
/// 順序を2本で揃えることになる。列が `Finished` を流さずに閉じたら、止められたか
/// プロセスが終わったか（どちらも別の経路が知っている）
#[derive(Debug)]
pub enum AnalysisStreamItem {
    /// 途中経過
    Update(AnalysisResult),
    /// エンジンが自分で `bestmove` を返した。止めた探索の `bestmove` は流れない
    /// （`Search::stop` が受けて捨てる）
    Finished(AnalysisResult),
}

/// 時間か深度を決めた検討で、止めた後の結果。**上限まで答えなければ失敗にする**
fn result_after_stop(
    stopped: Result<StopOutcome, EngineError>,
    result: AnalysisResult,
) -> Result<AnalysisResult, EngineError> {
    match stopped {
        Ok(StopOutcome::Stopped) => Ok(result),
        Ok(StopOutcome::Unanswered) => Err(EngineError::Timeout(format!(
            "{TIMED_OUT} waiting for a bestmove after stop"
        ))),
        Err(e) => Err(e),
    }
}

/// 止めるリクエストへ答える。止めるものが無かった回と、届かなかった回は「止まった」と答える
/// （`EngineAnalyzer::stop_analysis` の doc）。頼んだ者が居なければ何もしない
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

/// 止めに上限まで答えなかった探索の、遅れた答えを待ってから `unanswered` を下ろす。
/// 出力が終わった回も下ろす（落としたプロセスには、もう次の `go` を書かない）
async fn wait_for_late_answer(late: LateAnswer, unanswered: Arc<watch::Sender<bool>>) {
    match late.wait().await {
        Ok(()) => log::info!(target: LOGT, "stop: the engine answered late"),
        Err(e) => log::debug!(target: LOGT, "stop: ended before a late answer: {e}"),
    }
    unanswered.send_replace(false);
}

/// 目標深度に届いたか。
///
/// `None`（時間だけで打ち切る検討）では**常に偽**。ここが真を返すと `stop` が飛ぶので、
/// 深度を指定していない検討まで途中で止めてしまう。
fn reached_depth(result: &AnalysisResult, target: Option<u32>) -> bool {
    let Some(target) = target else {
        return false;
    };
    depth_of_rank(result, 1).is_some_and(|depth| depth >= target)
}

/// 検討に使うエンジン1本の起動と探索
///
/// 検討が使うエンジンは、対局が使うものと同じレジストリ（`EngineRegistry`）に載る。
/// ここが持つのは「そのうちどれが検討用か」だけ。
pub struct EngineAnalyzer {
    registry: Arc<EngineRegistry>,
    /// `engine_id` から外したプロセスを待機させ、次の起動で借りる先（`pool`）
    pool: Arc<EnginePool>,
    engine_id: Arc<RwLock<Option<EngineId>>>,
    state: Arc<RwLock<AnalyzerState>>,
    /// 走っている探索（無限・時間・深度のどれでも）へ、止めるリクエストを渡すチャネルの送り手。
    ///
    /// **探索（`Search`）を持つのは探索を回す側**（`run_infinite_search` と
    /// `collect_until_bestmove`）で、ここはリクエストを渡すだけ。**`Some` は「走っている」を意味しない。**
    /// 探索が自分で終わっても送り手は残り、終わった探索へのリクエストは送れずに返る（止めるものが無かったと読む）
    search_stop: Mutex<Option<oneshot::Sender<StopReply>>>,

    /// `stop` の答えが上限までに来なかった。**立っている間は `position` と `go` を通さない。**
    ///
    /// 立てるのは止める手順（`stop_search`）で、下ろすのはそれが起こしたタスクが遅れた答え
    /// （`LateAnswer`）を待ち終えたときと、プロセスを落としたとき。
    /// `Sender` なのは、`watch_answered` が答えを待つため。
    unanswered: Arc<watch::Sender<bool>>,

    /// 進行中の起動（`start_engine`）の世代と取り消しの欄。
    ///
    /// **世代を Rust の側に持つ。** 起動中のプロセスは `usiok` と `readyok` を待つ間
    /// `engine_id` に居ないので、止める・切り替える呼び出しは ID では届かない。
    /// ここの取り消しの欄を立てれば、起動中のプロセスも落ちる。起動が `engine_id` へ書くのは
    /// `publish` を通して、世代が最新のときだけ（同じロックの下で検査する）
    startup: Arc<Mutex<Startup>>,

    /// 進行中の起動が終わるのを待たせる。起動（`start_engine`）は世代を上げた後に書き手として取り、返るまで持つ。
    /// 局面を受けて読む開始（`wait_started`）は読み手として取る。取り消された起動はすぐ返るので、次の起動を待たせない
    start_gate: RwLock<()>,
}

#[derive(Default)]
struct Startup {
    generation: u64,
    cancel: Option<CancellationToken>,
    /// これまでに受けた起動・停止の要求のうち最も新しい番号（`Request`）
    latest_request: Request,
    /// `engine_id` に載せたプロセスを起動した要求の番号。止めに答えない知らせに載せる
    /// （`EngineAnalyzer::started_by`）。**載せるのと同じロックの下で書く**（`publish`）
    started_by: Request,
    /// `engine_id` に載せたプロセスを起こした設定と、そのときの起動の結果。
    /// 同じ設定の起動を、プロセスを起こし直さずに返すのに使う（`reuse`）
    running: Option<Running>,
}

/// 起動済みのプロセスを起こした設定
struct Running {
    engine_path: String,
    /// `StartInput` を `format!("{input:?}")` で文字列にしたもの
    input: String,
    outcome: StartOutcome,
    /// 待機させるときに要るもの（`pool::Parked`）
    origin: Origin,
    applied: Applied,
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
/// `startup` のロックに着く前に別の `await` を挟む（`bridge.rs` の `release_sessions` /
/// `stop_all_sessions`）。後から撃った要求が先にロックを取ると、Rust の世代の順が逆転し、
/// フロントが捨てた古い起動が `engine_id` に載って、新しい要求のほうが取り消される。
/// 番号が最新より古い要求は、何もせずに断る。
///
/// **同じ番号は断らない。** 申告の取得の番号（`probe::ProbeRequest`）は同じ番号も断るが、
/// あちらは後始末で番号を見て自分を見分けるため。こちらの後始末は Rust の世代
/// （`Startup::generation`）で見分けるので、同じ番号が2度来ても前の起動の欄を外さない
pub type Request = u64;

/// 止めるリクエストへの答えを返す送り手（`EngineAnalyzer::stop_analysis` が待つ）
type StopReply = oneshot::Sender<StopOutcome>;

#[derive(Debug, Clone, Default)]
struct AnalyzerState {
    current_position: Option<String>,
    analysis_count: u64,
}

impl EngineAnalyzer {
    pub fn new(registry: Arc<EngineRegistry>, pool: Arc<EnginePool>) -> Self {
        Self {
            registry,
            pool,
            engine_id: Arc::new(RwLock::new(None)),
            state: Arc::new(RwLock::new(AnalyzerState::default())),
            search_stop: Mutex::new(None),
            unanswered: Arc::new(watch::channel(false).0),
            startup: Arc::new(Mutex::new(Startup::default())),
            start_gate: RwLock::new(()),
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

    /// 検討のエンジンが載っているか（起動を終えてレジストリに居る）
    pub async fn has_engine(&self) -> bool {
        self.protocol().await.is_ok()
    }

    /// 検討用のエンジンを起動し、設定を送って `readyok` まで待つ。**1つの呼び出しで通す。**
    ///
    /// 同じ設定で起こしたプロセスが使えるなら、起こし直さずにそのときの結果を返す（`reuse`。要求の番号もそこで受ける）。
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
        if let Some(outcome) = self.reuse(engine_path, input, request).await {
            log::debug!(target: LOGT, "start_engine: reused the running engine");
            return Ok(outcome);
        }
        let Some((generation, cancel)) = self.begin_start(request).await else {
            return Err(superseded_request());
        };
        let _gate = self.start_gate.write().await;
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

        let started = analysis_start::start(&self.registry, engine_path, input, &cancel).await;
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
            analysis_start::bind_for(
                &parked.process.info.options,
                input,
                origin.eval_target(),
                parked.applied.book_path_support,
            )
        };
        let fits = |parked: &Parked| {
            let declared = &parked.process.info.options;
            binding::heavy_values(declared, &parked.applied.sent)
                == binding::heavy_values(declared, &bound(parked).options)
        };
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
                log::warn!(target: LOGT, "start_engine: could not reuse {id}; starting another: {e}");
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

    /// 載せたプロセスを起こした設定を覚える（`reuse` と、待機させるときに使う）。世代が古ければ何もしない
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
            startup.running = Some(Running {
                engine_path: engine_path.to_string(),
                input: format!("{input:?}"),
                outcome: outcome.clone(),
                origin,
                applied,
            });
        }
    }

    /// 同じ設定で起こしたプロセスが生きていて、探索しておらず、`stop` に答えていて、ほかの起動が進んでいなければ、
    /// 起こし直さずにそのときの結果を返す。要求は受けたことにする（`latest_request` と `started_by`）。
    /// 覚えた局面は消す（起こし直したときと同じく、局面を送り直させる）
    async fn reuse(
        &self,
        engine_path: &str,
        input: &StartInput,
        request: Request,
    ) -> Option<StartOutcome> {
        let mut startup = self.startup.lock().await;
        if startup.is_superseded(request) || startup.cancel.is_some() || *self.unanswered.borrow() {
            return None;
        }
        let running = startup.running.as_ref()?;
        if running.engine_path != engine_path || running.input != format!("{input:?}") {
            return None;
        }
        let id = self.engine_id.read().await.clone()?;
        // **探索中のプロセスは使わない。** 席を空けても探索は止まらないので、使うと次の開始が
        // 前の探索の終わりを待ったまま断られる
        let idle = match self.registry.get(&id).await {
            Some(process) => process.protocol().is_idle(),
            None => false,
        };
        if !idle {
            return None;
        }
        let outcome = running.outcome.clone();
        startup.latest_request = request;
        startup.started_by = request;
        self.state.write().await.current_position = None;
        Some(outcome)
    }

    /// 新しい起動を始める（`take_over`）。返すのはその起動の世代と取り消しの欄
    async fn begin_start(&self, request: Request) -> Option<(u64, CancellationToken)> {
        let cancel = CancellationToken::new();
        let generation = self.take_over(request, Some(cancel.clone())).await?;
        Some((generation, cancel))
    }

    /// 要求を受け、いまのプロセスを手放す。**起こす起動と `shutdown` はどちらもここを通す**（使い回す起動は `reuse`）。
    ///
    /// 世代を上げ、進行中の起動を取り消して `next` に置き換え、覚えた局面を消し、
    /// `engine_id` から外したプロセスを待機させる（`release`）。`request` が既に受けた要求より古ければ何もせず `None`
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
            self.state.write().await.current_position = None;
            let running = startup.running.take();
            (
                startup.generation,
                self.engine_id.write().await.take().map(|id| (id, running)),
            )
        };
        if let Some((id, running)) = previous {
            self.release(&id, running).await;
        }
        Some(generation)
    }

    /// 外したプロセスを待機させる。**`stop` に答えていないか、起こした設定を覚えていなければ落とす**
    /// （待機させてよいのは探索しておらず閉じていないプロセスだけ。`EnginePool::park` が探索中のものを落とす）
    async fn release(&self, id: &str, running: Option<Running>) {
        let process = self.registry.get(id).await;
        match (running, process) {
            (Some(running), Some(process)) if !*self.unanswered.borrow() => {
                self.pool
                    .park(Parked {
                        process,
                        origin: running.origin,
                        role: Role::Analysis,
                        applied: running.applied,
                        after_game: false,
                    })
                    .await;
            }
            _ => self.drop_engine(id).await,
        }
    }

    /// 起動を終えたプロセスを `engine_id` に載せる。世代が古ければ落として `Cancelled`。
    ///
    /// **世代の確認と `engine_id` への書き込みを同じロックの下で。** 離すと、検査してから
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
        *self.engine_id.write().await = Some(process.id.clone());
        Ok(process.info.clone())
    }

    /// 検討用エンジンのプロトコル層。起動していなければ `NotInitialized`。
    async fn protocol(&self) -> Result<UsiProtocol, EngineError> {
        let id = self
            .engine_id
            .read()
            .await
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

    /// エンジンを落とす。`stop` に答えていないなら `quit` を待たない
    async fn drop_engine(&self, id: &str) {
        if self.unanswered.send_replace(false) {
            self.registry.kill(id).await;
        } else {
            self.registry.shutdown(id).await;
        }
    }

    /// `stop` に答えていないなら断る
    fn refuse_if_unanswered(&self) -> Result<(), EngineError> {
        if *self.unanswered.borrow() {
            return Err(EngineError::InvalidState(
                "the engine has not answered stop yet".to_string(),
            ));
        }
        Ok(())
    }

    /// `stop` に答えが来るのを待つ。**プロセスを落としても返る**（呼び出し側は番号で捨てられる）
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
    /// 落とした後も前の番号のまま残る。読み手（`bridge` の停止）が知らせに載せるのは
    /// 止めに答えなかったときだけで、それは起動したプロセスがあるときに限る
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
        self.state.write().await.current_position = Some(position.to_string());
        Ok(())
    }

    /// 覚えた局面で探索を始める（手順「探索」）。**`position` と `go` を送る経路は全部ここを通す。**
    /// 答えていないエンジンには何も書かない。返すのは探索と、それへの止めるリクエストを受ける側
    async fn start_search(
        &self,
        params: ThinkParams,
    ) -> Result<(Search, oneshot::Receiver<StopReply>), EngineError> {
        let protocol = self.protocol().await?;
        self.refuse_if_unanswered()?;
        // **局面が無いなら `go` も出さない。** エンジンの中の前の局面か初期局面を読んで、
        // 盤と違う候補手が黙って出る
        let position = self.state.read().await.current_position.clone();
        let position = position.ok_or_else(|| {
            EngineError::InvalidState("no position has been set for this engine".to_string())
        })?;
        let search = protocol.search(position, params).await?;
        let (stop_tx, stop_rx) = oneshot::channel();
        *self.search_stop.lock().await = Some(stop_tx);
        Ok((search, stop_rx))
    }

    /// 検討用エンジンが直近に出した行。待たない（`UsiProtocol::recent_output`）
    pub async fn recent_output(&self) -> Option<String> {
        self.protocol().await.ok()?.recent_output()
    }

    /// 検討用エンジンの終わりを見るハンドル。起動していなければ `None`（見張るものが無い）
    pub async fn end_watch(&self) -> Option<EngineEndWatch> {
        Some(self.protocol().await.ok()?.end_watch())
    }

    /// 無限の検討を始め、途中経過と終わりを流す列を返す
    pub async fn start_infinite_analysis(
        &self,
    ) -> Result<mpsc::UnboundedReceiver<AnalysisStreamItem>, EngineError> {
        log::debug!(target: LOGT, "analysis.infinite.start: requested");
        let (search, stop_rx) = self.start_search(ThinkParams::new().infinite()).await?;

        let (result_tx, result_rx) = mpsc::unbounded_channel();
        tokio::spawn(Self::run_infinite_search(
            search,
            stop_rx,
            result_tx,
            Arc::clone(&self.state),
            Arc::clone(&self.unanswered),
        ));
        log::info!(target: LOGT, "analysis.infinite.started");
        Ok(result_rx)
    }

    /// 時間を決めた検討。`begun` は `go` を書いた後に1度呼ぶ（呼び出し側は、ほかの探索の開始と順番を分けるロックを
    /// ここで放す。結果を待つ間は放しておく）
    pub async fn analyze_with_time(
        &self,
        time_limit: Duration,
        begun: impl FnOnce() + Send,
    ) -> Result<AnalysisResult, EngineError> {
        let (search, stop_rx) = self
            .start_search(ThinkParams::new().byoyomi(time_limit))
            .await?;
        begun();
        let analysis_result =
            Self::collect_until_bestmove(search, stop_rx, &self.unanswered, time_limit, None)
                .await?;
        self.count_analysis().await;
        Ok(analysis_result)
    }

    /// 深度を決めた検討。
    ///
    /// **目標に届かなくても結果は返る。** 届いたかは `DepthOutcome::reached` を見ること。
    /// 届かない理由は `DEPTH_ANALYSIS_BUDGET` に当たったときで、
    /// 深度22の結果を深度40の検討として読ませないためにこの欄がある。
    /// `begun` は `analyze_with_time` と同じ
    pub async fn analyze_with_depth(
        &self,
        depth_limit: u32,
        begun: impl FnOnce() + Send,
    ) -> Result<DepthOutcome, EngineError> {
        // 深度は載せられないので、時間だけを渡して `info depth` を見張る
        let (search, stop_rx) = self
            .start_search(ThinkParams::new().byoyomi(DEPTH_ANALYSIS_BUDGET))
            .await?;
        begun();
        let analysis_result = Self::collect_until_bestmove(
            search,
            stop_rx,
            &self.unanswered,
            DEPTH_ANALYSIS_BUDGET,
            Some(depth_limit),
        )
        .await?;
        self.count_analysis().await;

        let deepest = depth_of_rank(&analysis_result, 1);
        Ok(DepthOutcome {
            reached: reached_depth(&analysis_result, Some(depth_limit)),
            deepest,
            requested: depth_limit,
            result: analysis_result,
        })
    }

    /// 終わった検討の数を1つ増やす
    async fn count_analysis(&self) {
        self.state.write().await.analysis_count += 1;
    }

    /// 検討を止める。
    ///
    /// **エンジンが既に居なくても、届かなくても成功にする。** 要求は「止まっていること」で、
    /// 落ちているならその要求は満たせている。届かない理由（書けない、終わった）は終わりの見張り
    /// （`bridge` の `watch_engine_end`）が別に知らせる。`Err` を返すと、後片付けの途中に
    /// 置かれた呼び出し（`stop_all_sessions`）が `?` で折れて、その先のレジストリの掃除まで走らなくなる。
    ///
    /// 止めるのは探索を回す側（`run_infinite_search` と `collect_until_bestmove`）で、
    /// ここは頼んで答えを待つだけ。**答えは `bestmove` を待ってから返る**（`stop_search`）。
    /// `stop` を書けただけでは探索は終わっておらず、ここで返すと、呼び出し側は次の `go` をその前に出す。
    /// 上限までに答えが来なければ `Unanswered`
    pub async fn stop_analysis(&self) -> Result<StopOutcome, EngineError> {
        if let Err(e) = self.protocol().await {
            log::debug!(target: LOGT, "stop_analysis: nothing to stop ({e})");
            return Ok(StopOutcome::Stopped);
        }

        // 既に待ち切った探索へ撃ち直しても、同じ上限を待つだけ
        if *self.unanswered.borrow() {
            return Ok(StopOutcome::Unanswered);
        }

        let Some(stop) = self.search_stop.lock().await.take() else {
            return Ok(StopOutcome::Stopped);
        };
        let (reply, answer) = oneshot::channel();
        if stop.send(reply).is_err() {
            log::debug!(target: LOGT, "stop_analysis: the search had already ended");
            return Ok(StopOutcome::Stopped);
        }
        // 答えずに抜けたなら、探索はもう持たれていない
        Ok(answer.await.unwrap_or(StopOutcome::Stopped))
    }

    /// これまでに回した検討の数を返す
    pub async fn get_analysis_stats(&self) -> u64 {
        self.state.read().await.analysis_count
    }

    /// 無限の検討の探索を1本持ち、届いた行を結果の列へ読み替える。止めるリクエストが来たら止めて答える
    async fn run_infinite_search(
        mut search: Search,
        mut stop_requested: oneshot::Receiver<StopReply>,
        result_tx: mpsc::UnboundedSender<AnalysisStreamItem>,
        state: Arc<RwLock<AnalyzerState>>,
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
                    let stopped = Self::stop_search(search, &unanswered).await;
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
                // 出力が終わった。知らせるのは終わりの見張り（`bridge` の `watch_engine_end`）
                Ok(None) | Err(_) => break,
            }
        }
        {
            let mut st = state.write().await;
            st.analysis_count = st.analysis_count.wrapping_add(1);
        }
        log::debug!(target: LOGT, "stream: end processed={}", processed);
    }

    /// 探索を止める（`Search::stop`）。上限まで答えなければ `unanswered` を立て、
    /// 遅れた答えを待って下ろすタスクを起こす。
    ///
    /// **立ててから返す。** 返してから立てると、呼び出し側が次の `go` を通す区間ができる。
    /// 遅れた `bestmove` が来るまで状態機械が止め待ちに残り、このプロセスで次の探索を断る。
    /// 届かない回はその理由で断る
    async fn stop_search(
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

    /// `bestmove` が返るまで応答を集める。
    ///
    /// **締切で黙って抜けない。** 抜けるだけだとエンジンの探索は走ったままで、
    /// こちらは席を返す。席は空くので**次の検討は始まってしまい**、
    /// 同じエンジンへ2本目の `go` が出る。締切に当たったら止め（`Search::stop`）、
    /// `bestmove` を `ANALYSIS_STOP_GRACE` まで待つ。
    ///
    /// `target_depth` を渡すと、その深度に届いた時点でも止める。
    /// 深度と時間で入口は分かれるが、**待ち方と後始末は同じ**なのでここで1本にまとめてある。
    ///
    /// 止めるリクエスト（`EngineAnalyzer::stop_analysis`）が来たら、止めてそこへ答え、ここまでの結果を返す
    async fn collect_until_bestmove(
        mut search: Search,
        mut stop_requested: oneshot::Receiver<StopReply>,
        unanswered: &Arc<watch::Sender<bool>>,
        budget: Duration,
        target_depth: Option<u32>,
    ) -> Result<AnalysisResult, EngineError> {
        let mut result = AnalysisResult::default();
        let deadline = tokio::time::Instant::now() + budget + BESTMOVE_GRACE;

        loop {
            let line = tokio::select! {
                biased;
                request = &mut stop_requested => {
                    let stopped = Self::stop_search(search, unanswered).await;
                    answer_stop_request(request.ok(), &stopped);
                    return result_after_stop(stopped, result);
                }
                _ = tokio::time::sleep_until(deadline) => {
                    let stopped = Self::stop_search(search, unanswered).await;
                    return result_after_stop(stopped, result);
                }
                line = search.next_line() => line?,
            };
            match line {
                Some(SearchLine::Info(info_params)) => {
                    apply_info_params(&info_params, &mut result);
                    if reached_depth(&result, target_depth) {
                        let stopped = Self::stop_search(search, unanswered).await;
                        return result_after_stop(stopped, result);
                    }
                }
                Some(SearchLine::Checkmate(checkmate_params)) => {
                    Self::process_checkmate(&checkmate_params, &mut result);
                }
                Some(SearchLine::BestMove(_)) | None => return Ok(result),
            }
        }
    }

    /// 検討の探索に来た `checkmate`（通常の `go` で詰みを返すエンジンがある）。手順だけを結果に載せ、
    /// 詰まない・時間切れ・非対応・読めないは空の手順にする（言い分けるのは詰み探索 `mate_search`）
    fn process_checkmate(answer: &MateAnswer, result: &mut AnalysisResult) {
        result.mate_sequence = Some(match answer {
            MateAnswer::Mate(moves) => moves.clone(),
            MateAnswer::NoMate
            | MateAnswer::Timeout
            | MateAnswer::NotImplemented
            | MateAnswer::Unreadable(_) => Vec::new(),
        });
    }
}

/// 要求が、既に受けたより新しい要求に追い越されていた（`Request`）
fn superseded_request() -> EngineError {
    EngineError::Cancelled("a newer request was already received".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn result_with_depth(depth: u32) -> AnalysisResult {
        AnalysisResult {
            candidates: vec![AnalysisCandidate {
                rank: 1,
                first_move: None,
                pv_line: Vec::new(),
                evaluation: None,
                depth: Some(depth),
                nodes: None,
                time_ms: None,
                from_book: false,
            }],
            ..Default::default()
        }
    }

    /// 深度を指定していない検討を、深度で止めないこと。
    ///
    /// **`None` で真を返すと `stop` が飛ぶ。** 時間だけで打ち切るはずの検討が、
    /// エンジンが最初の `info depth` を出した時点で止まる
    #[test]
    fn a_time_only_analysis_is_never_cut_short_by_depth() {
        for depth in [0, 1, 20, u32::MAX] {
            assert!(
                !reached_depth(&result_with_depth(depth), None),
                "深度 {depth} で止めてはいけない"
            );
        }
    }

    /// 届いたかの境目。**「以上」であること。**
    ///
    /// `>` にすると、目標ちょうどで止まらずに次の深度まで探索が続く。
    /// 深度を指定した意味が無くなる
    #[test]
    fn the_target_depth_itself_counts_as_reached() {
        assert!(!reached_depth(&result_with_depth(9), Some(10)));
        assert!(reached_depth(&result_with_depth(10), Some(10)));
        assert!(reached_depth(&result_with_depth(11), Some(10)));
    }

    /// 候補がまだ1つも来ていない段階で止めないこと
    #[test]
    fn nothing_is_reached_before_the_first_info() {
        assert!(!reached_depth(&AnalysisResult::default(), Some(1)));
    }

    /// 起動（`start_engine`）を実プロセスでテストする
    #[cfg(unix)]
    mod starting {
        use super::*;
        use crate::engine::protocol::USI_OK_TIMEOUT;
        use crate::engine::registry::script::place_script as place;
        use std::path::Path;

        /// `usi` に答え、`isready` に答えない台本
        const NEVER_READY: &str = r#"while read line; do
  case "$line" in
    usi) printf 'id name Silent\nusiok\n' ;;
  esac
done"#;

        /// `usi` と `isready` に答える台本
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
            let dir = test_support::dir::temp_dir("analyzer-start-reuse");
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

        /// 探索中のプロセスは、同じ設定でも使わずに起こし直す。席を空けても探索は止まらないので、
        /// 使うと次の検討の開始が前の探索の終わりを待ったまま断られる
        #[tokio::test]
        async fn a_searching_engine_is_replaced_even_for_the_same_settings() {
            let dir = test_support::dir::temp_dir("analyzer-start-reuse-searching");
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
                .set_position("startpos")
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
                .set_position("startpos")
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
            assert_eq!(analyzer.engine_id.read().await.as_ref(), ids.first());

            analyzer.shutdown(10).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// `usi` を受けたら目印のファイルを置き、答えない台本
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

        /// `BookDir` と選択肢の `BookFile` を申告し、受けた行を書き残す台本。`mode` で定跡まわりの答え方を変える:
        /// `reject`（V9.00: 選択肢に無い `BookFile` に `combo value not found`）、`read`（V8.30: 黙って受け、
        /// `isready` で `read book file : <パス>`）、`cantread`（受けて `can't read file : <パス>`）、
        /// `silent`（受けて何も言わない）、`noanswer`（2回目の `usi` に答えない）、`exit`（検査で落ちる）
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
        /// 読めたかを `readyok` までの出力で検査する。どの答え方でも黙って別の定跡で動かさない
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

        /// 2回目の `usi` に答えないエンジンは、上限で「答えなかった」として定跡を切り、名前の問題とは別の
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
    /// 時間と深度を決めた検討を実プロセスでテストする（`docs/state-transitions/engine.md` の T7・T8）
    #[cfg(unix)]
    mod searching {
        use super::*;
        use crate::engine::registry::script::place_script as place;

        /// 受けた行を `seen.log` に残し、`go` と `stop` の答えを差し替える台本
        fn script(on_go: &str, on_stop: &str) -> String {
            format!(
                r#"while read line; do
  echo "$line" >> seen.log
  case "$line" in
    usi) printf 'id name Searching\nusiok\n' ;;
    isready) echo readyok ;;
    go*) {on_go} ;;
    stop) {on_stop} ;;
  esac
done"#
            )
        }

        async fn started(name: &str, body: &str) -> (EngineAnalyzer, std::path::PathBuf) {
            let dir = test_support::dir::temp_dir(name);
            let path = place(&dir, "engine.sh", body).await;
            let analyzer = {
                let registry = Arc::new(EngineRegistry::new());
                EngineAnalyzer::new(Arc::clone(&registry), Arc::new(EnginePool::new(registry)))
            };
            analyzer
                .start_engine(path.to_str().expect("パス"), &StartInput::default(), 1)
                .await
                .expect("起動できる");
            analyzer
                .set_position("startpos")
                .await
                .expect("局面を覚える");
            (analyzer, dir)
        }

        fn seen(dir: &std::path::Path) -> String {
            std::fs::read_to_string(dir.join("seen.log")).unwrap_or_default()
        }

        /// (Q3, L7): 時間を決めた検討は、その探索の `bestmove` で結果を返す。
        ///
        /// **上限を待たずに返ることを見る。** 検討の上限（30秒）より外側の上限（10秒）を短く
        /// 取ってあるので、`bestmove` で抜けずに上限まで待つ実装は外側の上限で落ちる。
        /// `stop` の断言は別のことを見る: `bestmove` を受けた後に要らない `stop` を書かないこと
        #[tokio::test]
        async fn a_timed_analysis_returns_at_its_bestmove() {
            let body = script(
                "echo 'info depth 5 multipv 1 score cp 42 pv 2g2f 8c8d'; echo 'bestmove 2g2f ponder 8c8d'",
                ":",
            );
            let (analyzer, dir) = started("analyzer-timed", &body).await;

            let result = tokio::time::timeout(
                Duration::from_secs(10),
                analyzer.analyze_with_time(Duration::from_secs(30), || {}),
            )
            .await
            .expect("`bestmove` を受けても返らない")
            .expect("結果が返る");

            let best = result.candidates.first().expect("候補手が無い");
            assert_eq!(best.first_move.as_deref(), Some("2g2f"));
            assert_eq!(best.depth, Some(5));
            assert!(
                !seen(&dir).lines().any(|l| l == "stop"),
                "`bestmove` を待たずに止めている: {}",
                seen(&dir)
            );
            analyzer.shutdown(2).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// (Q3, L5) (Q3, R7): 深度を決めた検討は、目標の深度の `info` を受けたら `stop` を書き、
        /// その答えの `bestmove` で結果を返す。
        ///
        /// **台本は `stop` を受けるまで `bestmove` を書かない。** 書くと、深度を見て止めたのか
        /// エンジンが自分で終えたのかが分からない。止めないと時間の上限（`DEPTH_ANALYSIS_BUDGET`）まで
        /// 返らないので、外側の上限で落ちる
        #[tokio::test]
        async fn a_depth_analysis_stops_when_the_depth_is_reached() {
            // 探索は後ろで走らせ、`go` の後も行を読み続ける。前で書き切ると、早く書かれた
            // `stop` もパイプに溜まって深さ3の後に読まれ、深さを見て止めたのかが分からない。
            // 深さ3を書く直前に目印のファイル（`emitted3`）を残し、`stop` がその後に来たことを見る
            let body = script(
                "{ echo 'info depth 1 multipv 1 score cp 10 pv 7g7f'; \
                   echo 'info depth 2 multipv 1 score cp 20 pv 7g7f 3c3d'; \
                   sleep 0.3; echo emitted3 >> seen.log; \
                   echo 'info depth 3 multipv 1 score cp 30 pv 2g2f 8c8d 2f2e'; } &",
                "wait; echo 'bestmove 2g2f'",
            );
            let (analyzer, dir) = started("analyzer-depth", &body).await;

            let outcome = tokio::time::timeout(
                Duration::from_secs(10),
                analyzer.analyze_with_depth(3, || {}),
            )
            .await
            .expect("目標の深度に届いても止めていない")
            .expect("結果が返る");

            assert!(outcome.reached, "届いたのに届いていないと言う");
            assert_eq!(outcome.deepest, Some(3));
            assert_eq!(
                outcome
                    .result
                    .candidates
                    .first()
                    .and_then(|c| c.first_move.as_deref()),
                Some("2g2f")
            );
            let seen = seen(&dir);
            let lines: Vec<&str> = seen.lines().collect();
            let emitted = lines
                .iter()
                .position(|l| *l == "emitted3")
                .unwrap_or_else(|| panic!("台本が深さ3を書いていない: {seen}"));
            let stop = lines
                .iter()
                .position(|l| *l == "stop")
                .unwrap_or_else(|| panic!("`stop` を書いていない: {seen}"));
            assert!(
                emitted < stop,
                "目標の深度に届く前に `stop` を書いている: {seen}"
            );
            analyzer.shutdown(2).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 時間を決めた検討の止めに上限まで答えなければ、遅れた答えが来るまで次の `go` を通さない。
        ///
        /// 通すと、遅れた `bestmove` が次の探索の答えとして読まれる
        #[tokio::test]
        async fn a_timed_analysis_unanswered_at_its_stop_holds_back_the_next_go() {
            let body = script(":", "(sleep 4; echo 'bestmove 2g2f') &");
            let (analyzer, dir) = started("analyzer-timed-late", &body).await;

            let timed = analyzer
                .analyze_with_time(Duration::from_secs(1), || {})
                .await;
            assert!(matches!(timed, Err(EngineError::Timeout(_))), "{timed:?}");
            assert!(
                analyzer.start_infinite_analysis().await.is_err(),
                "止めに答えていないエンジンへ `go` を通している"
            );

            let answered =
                tokio::time::timeout(Duration::from_secs(10), analyzer.watch_answered()).await;
            // 中身は `()` なので、上限で切れたかだけを見る
            let Ok(()) = answered else {
                panic!("遅れた答えの後もフラグが下りない: {}", seen(&dir));
            };
            assert!(
                analyzer.start_infinite_analysis().await.is_ok(),
                "答えがあったのに次を読ませない"
            );
            analyzer.shutdown(2).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}
