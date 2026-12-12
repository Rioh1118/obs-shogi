//! 検討のセッションを配る。セッションは同時に1つだけで、走っている探索1本の持ち分を表す。
//!
//! 開始と停止を1本ずつ通し（`search_turn`）、探索の結果と出来事を `AnalysisEventSink` へ流す。
//! エンジンを起こすことと探索を回すことは `analyzer` が持ち、ここは誰がいつ読ませるかだけを決める。

use crate::engine::logging::{shown, MAX_SUMMARY_LEN};

use super::analysis_events::{AnalysisEvent, AnalysisEventSink, DiscardAnalysisEvents};
use super::analyzer::{AnalysisStreamItem, EngineAnalyzer, Refill, Request};
use super::mate_search::MateSearcher;
use super::pool::{EnginePool, Lender, Origin, Parked};
use super::registry::EngineRegistry;
use super::start_failure;
use super::start_input::StartInput;
use super::types::*;
use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{mpsc, Mutex, RwLock};

const LOGT: &str = "obs_shogi::engine::bridge";

/// 検討のセッションの持ち主。Tauri のコマンドは `commands::analysis` を通ってここへ来る
pub struct EngineBridge {
    analyzer: EngineAnalyzer,
    active_sessions: Arc<RwLock<HashMap<String, AnalysisSession>>>,
    events: Arc<RwLock<Arc<dyn AnalysisEventSink>>>,
    /// 開始と停止を1本ずつ通す。**開始の途中（セッションを取ってから `go` が線に出るまで）に停止が
    /// 割り込むと、セッションだけ消えてエンジンが読み続ける。** 順序をフロントの握手に頼らない
    search_turn: Mutex<()>,
    /// 詰み探索。**検討の探索と同時には走らせない**（`start_mate_search_impl` が検討を中断し、
    /// 検討を始める側が `stop` する）
    mate: MateSearcher,
}

/// 走っている解析1本ぶんの記録。**`active_sessions` の値**（鍵は `session_id`）。
///
/// この1エントリをセッションと呼ぶ（doc とフロントも同じ語を使う）。**セッションは同時に1つだけ。**
///
/// 何も持たない。居ることだけが意味を持つ。
///
/// **「解析中か」を表す欄は無い。** 走っているかどうかは
/// **`active_sessions` に居るかどうか**で表す。欄にすると同じことを2通りで
/// 表すことになり、片方だけ動いたとき（居るのに `false`、消えたのに `true`）を
/// 誰も検出できない。終わったセッションはエントリごと消す。
#[derive(Debug)]
struct AnalysisSession;

/// `session_id` を作る。接頭辞はログで探索の種類を見分けるため（今は無限の探索だけ）
fn new_session_id() -> String {
    format!("infinite_{}", uuid::Uuid::new_v4())
}

/// 停止を受け取ったことを記録する1行。
///
/// **フロントから来た綴りを、そのままログへ流さない。** `session_id` も `by` も
/// 同じ `invoke` の引数で、産地は webview。改行を通すとその後ろに好きなログ行を作れ、
/// 長さの上限が無いと1回の呼びで `LOG_FILE_BUDGET` を何周もできる——
/// **セッションが在ったのかどうかを後から言える記録**を、その1本で流し切れる。
///
/// **潰すのは載せる値だけ。** 照合（`sessions.remove`）には生の `session_id` を渡すこと
/// ——文字数で切るので、上限より長い ID を先に潰すと照合が永久に外れる。
///
/// **行を組むのはこの関数だけ。** テストがここを通らないと、入口の潰しを外す変異が
/// 素通りする（`engine::registry` の `spawn_ok_line` と同じ形）。
fn stop_start_line(session_id: &str, by: &str) -> String {
    format!(
        "stop_session: start session_id='{}' by='{}'",
        shown(session_id, MAX_SUMMARY_LEN),
        shown(by, MAX_SUMMARY_LEN)
    )
}

impl EngineBridge {
    pub fn new(registry: Arc<EngineRegistry>, pool: Arc<EnginePool>) -> Self {
        let events: Arc<RwLock<Arc<dyn AnalysisEventSink>>> =
            Arc::new(RwLock::new(Arc::new(DiscardAnalysisEvents)));
        Self {
            analyzer: EngineAnalyzer::new(Arc::clone(&registry), Arc::clone(&pool)),
            active_sessions: Arc::new(RwLock::new(HashMap::new())),
            mate: MateSearcher::new(registry, pool, Arc::clone(&events)),
            events,
            search_turn: Mutex::new(()),
        }
    }

    /// 出来事の宛先を差し替える。アプリの起動時に1回（`lib.rs`）
    pub async fn set_events(&self, events: Arc<dyn AnalysisEventSink>) {
        *self.events.write().await = events;
    }

    /// 検討のセッション（`active_sessions`）を全部空ける。エンジンを起こし直す前に、起動を試みる前に通す。
    ///
    /// フロントの後始末を当てにできない経路が在るため——ワークスペースの切り替えは
    /// webview をリロードするので、React の cleanup が1つも走らないままセッションが残る
    /// （クラッシュでも同じ）。残すと以後の `take_session` が全部断り、
    /// 利用者には「▶ を押しても何も起きない」としか見えない。
    ///
    /// **起動より前に呼ぶこと。** 起動が落ちた回にセッションを残すと、そのまま次の解析が
    /// 断られる——落ちた回こそ空けておく必要がある。
    async fn release_sessions(&self, what: &str) {
        let stale: Vec<String> = self
            .active_sessions
            .write()
            .await
            .drain()
            .map(|(id, _)| id)
            .collect();
        if !stale.is_empty() {
            log::warn!(
                target: LOGT,
                "{what}: dropped {} stale session(s) {:?}",
                stale.len(),
                stale
            );
        }
    }

    /// 解析用のエンジンを起こし、設定を送って `readyok` まで待つ（`EngineAnalyzer::start_engine`）。
    ///
    /// セッションは先に空ける（`release_sessions`）。失敗は種類に分けて返す
    /// （`start_failure::describe`）。画面の文言は種類から組み、`message` はログにだけ使う。
    ///
    /// `request` は順序の番号（`analyzer::Request`）。既に新しい要求を受けていれば、セッションにも
    /// 触らずに `Cancelled` で返す
    pub async fn start_analysis_engine_impl(
        &self,
        engine_path: String,
        input: StartInput,
        request: Request,
    ) -> Result<StartOutcome, StartFailure> {
        log::info!(target: LOGT, "start_analysis_engine: start");
        if self.analyzer.is_superseded(request).await {
            log::info!(target: LOGT, "start_analysis_engine: superseded");
            return Err(start_failure::classify(
                &EngineError::Cancelled("a newer request was already received".to_string()),
                false,
            ));
        }
        // **探索を止めてから外す。** 探索中のプロセスは待機させられず落ちる（`EnginePool::park`）ので、
        // 値だけを変えた起動でも起こし直しになる。止められなければセッションだけ空ける（答えないプロセスは落ちる）
        {
            let _turn = self.search_turn.lock().await;
            if let Err(message) = self.stop_all_sessions("start_analysis_engine").await {
                log::warn!(target: LOGT, "start_analysis_engine: could not stop: {message}");
            }
        }
        self.release_sessions("start_analysis_engine").await;

        let started = self
            .analyzer
            .start_engine(&engine_path, &input, request)
            .await;
        match started {
            Ok(outcome) => {
                log::info!(
                    target: LOGT,
                    "start_analysis_engine: ok ({} warning(s))",
                    outcome.warnings.len()
                );
                self.watch_engine_end(request).await;
                Ok(outcome)
            }
            Err(e) => {
                let failure =
                    start_failure::describe(&e, &engine_path, input.eval_path.as_deref()).await;
                if failure.kind == StartFailureKind::Cancelled {
                    log::info!(target: LOGT, "start_analysis_engine: cancelled: {}", failure.message);
                } else {
                    log::error!(
                        target: LOGT,
                        "start_analysis_engine: failed: {:?}: {}",
                        failure.kind,
                        failure.message
                    );
                }
                Err(failure)
            }
        }
    }

    /// 起動を終えたプロセスの終わりを見張り、自分で終わったらフロントへ知らせる。
    ///
    /// **`readyok` の直後に終わったプロセスも取りこぼさない。** 見張りは今の状態から見るので、
    /// ここへ来る前に閉じていればその場で知らせる。そのとき通知は起動の応答より先に着くので、
    /// 受け手が順序を吸収する（`entities/engine` の provider）。
    ///
    /// 起動の直後に次の起動が割り込むと、新しいプロセスを古い番号で見張ることがある。
    /// 古い番号の通知はフロントが捨てるので、取り違えにはならない
    async fn watch_engine_end(&self, request: Request) {
        let Some((id, mut watch)) = self.analyzer.held_end_watch().await else {
            return;
        };
        let events = Arc::clone(&self.events);
        let held = self.analyzer.held();
        tokio::spawn(async move {
            let end = watch.wait().await;
            // **外したプロセスの終わりは知らせない。** 対局へ貸したプロセスは、検討が同じ番号のまま
            // 別のプロセスを載せ直している。知らせると、フロントは今のエンジンが終わったと読む
            if held.read().await.as_deref() != Some(id.as_str()) {
                log::debug!(target: LOGT, "engine {id} ended after it was let go request={request}");
                return;
            }
            match end {
                EngineEnd::Exited => {
                    log::warn!(target: LOGT, "engine exited on its own request={request}");
                    Self::emit_to(
                        &events,
                        AnalysisEvent::EngineExited(EngineExited {
                            request,
                            last_output: watch.final_output().await,
                        }),
                    )
                    .await;
                }
                EngineEnd::Stalled => {
                    log::warn!(target: LOGT, "engine stopped reading stdin request={request}");
                    let unresponsive = EngineUnresponsive {
                        request,
                        reason: UnresponsiveReason::Unwritable,
                        last_output: watch.final_output().await,
                    };
                    Self::emit_to(&events, AnalysisEvent::EngineUnresponsive(unresponsive)).await;
                }
                EngineEnd::Requested => {}
            }
        });
    }

    /// 対局へ貸した後に、検討のエンジンを同じ設定で載せ直す。載せたら終わりを見張る。
    /// 起こせなければ、検討のエンジンが終わったと知らせる（フロントは起動済みと読んでいるので、ほかに知る経路が無い）
    async fn refill(&self, refill: Refill) {
        let request = refill.request;
        match self.analyzer.refill(refill).await {
            Ok(_) => {
                log::info!(target: LOGT, "refill: ok request={request}");
                self.watch_engine_end(request).await;
            }
            Err(EngineError::Cancelled(_)) => {
                log::info!(target: LOGT, "refill: replaced by a newer request");
            }
            Err(e) => {
                log::error!(target: LOGT, "refill: could not start another engine: {e}");
                Self::emit_to(
                    &self.events,
                    AnalysisEvent::EngineExited(EngineExited {
                        request,
                        last_output: None,
                    }),
                )
                .await;
            }
        }
    }

    /// 解析のセッションを1本登録し、その `session_id` を返す。
    ///
    /// **同時に走らせるのは1本まで。** 既に走っていれば断る。
    ///
    /// 検査と登録を同じロック区間でやる。分けると、2本の `invoke` が
    /// 両方とも「走っていない」を見てから両方とも登録する区間ができ、
    /// **探索中のエンジンへ2本目の `go` が出る**
    /// （USI は探索中の `position` / `go` を認めない）。
    /// 対局側が `Activity` と `Handover` で守っているのと同じ不変条件。
    ///
    /// 解析を始める経路は全部ここを通ること。通らない経路があると、
    /// その解析が走っている間ずっと「走っていない」に見える。
    async fn take_session(&self) -> Result<String, String> {
        let mut sessions = self.active_sessions.write().await;
        if !sessions.is_empty() {
            return Err("Analysis already running".to_string());
        }

        let session_id = new_session_id();
        sessions.insert(session_id.clone(), AnalysisSession);
        Ok(session_id)
    }

    /// セッションを閉じる。**失敗した経路も必ず通ること。**
    /// 通らないとセッションが残り、以後の解析が全部「既に走っている」で断られる
    async fn release_session(&self, session_id: &str) {
        self.active_sessions.write().await.remove(session_id);
    }

    /// 解析用のエンジンを落とす。`request` は順序の番号（`analyzer::Request`）で、既に新しい
    /// 要求を受けていれば何もしない（後から撃たれた起動を落とさない）
    pub async fn shutdown_engine_impl(&self, request: Request) -> Result<(), String> {
        log::info!(target: LOGT, "shutdown_engine: start");
        if self.analyzer.is_superseded(request).await {
            log::info!(target: LOGT, "shutdown_engine: superseded");
            return Ok(());
        }

        let _turn = self.search_turn.lock().await;

        // **止められなくてもセッションの掃除まで進む。** `?` で折れると
        // `engine_id` が `Some` のまま残り、以降どのコマンドも
        // 「Engine is no longer running」を返すだけになる（終了ボタンが直せない）
        if let Err(e) = self.stop_all_sessions("shutdown").await {
            log::warn!(
                target: LOGT,
                "shutdown_engine: could not stop sessions, continuing: {e}"
            );
        }

        match self.analyzer.shutdown(request).await {
            Ok(_) => {
                log::info!(target: LOGT, "shutdown_engine: ok");
                Ok(())
            }
            Err(e) => {
                log::error!(target: LOGT, "shutdown_engine: failed: {:?}", e);
                Err(format!("Engine shutdown failed: {e}"))
            }
        }
    }

    /// 詰み探索を始める（`MateSearcher::start`）。**検討の探索を先に中断する。** 検討のエンジンは落とさない。
    /// 検討が `stop` に答えなければ始めない（V6 は `stop_all_sessions` が知らせる）。
    ///
    /// 検討のエンジンを起こし直している間（前のプロセスを落とし終えるまでの数百ミリ秒）は、検討に
    /// 止めるものが無いと答えるので、落ちかけの検討と短く重なりうる。前のプロセスは必ず落ちるので待たない
    ///
    /// `reserve` は検討を中断するのと同じ順番の中で呼ぶ。順番を放してから呼ぶと、その間に始まった検討と
    /// 同時に走る
    pub async fn start_mate_search_impl(
        &self,
        engine_path: &str,
        input: &StartInput,
        position: String,
        limit_ms: Option<u64>,
    ) -> Result<String, MateStartFailure> {
        let reservation = {
            let _turn = self.search_turn.lock().await;
            let reservation = self.mate.reserve().await;
            match self.stop_all_sessions("mate-search").await {
                Ok(StopOutcome::Stopped) => reservation,
                Ok(StopOutcome::Unanswered) => return Err(MateStartFailure::AnalysisUnresponsive),
                Err(message) => return Err(MateStartFailure::Refused { message }),
            }
        };
        self.mate
            .start(
                reservation,
                engine_path,
                input,
                position,
                limit_ms.map(Duration::from_millis),
            )
            .await
    }

    /// 詰み探索を止める。走っていなければ何もしない。
    ///
    /// **始める側と同じ順番に並ぶ。** 並ばずに止めると、順番を待っている `start_mate_search_impl` が
    /// 止めた後で `reserve` し、中止したはずの探索が始まる（順番は来た順に回る）
    pub async fn stop_mate_search_impl(&self) {
        let _turn = self.search_turn.lock().await;
        self.mate.stop().await;
    }

    /// 局面を受けて検討を始め、セッションの識別子を返す。**前の検討は先に止める**（新しい開始が前の開始を追い越す）。
    ///
    /// エンジンを起動している途中なら、起動が終わるのを待ってから読む（`wait_started`）。画面は準備ができたかを
    /// 見ずに呼んでよい。エンジンが動いていなければ `no_engine` で断る
    pub async fn start_analysis_impl(&self, position: String) -> Result<String, StartRefusal> {
        let _turn = self.turn_with_engine().await?;
        match self.stop_all_sessions("start_analysis").await {
            Ok(StopOutcome::Stopped) => {}
            Ok(StopOutcome::Unanswered) => {
                return Err(StartRefusal {
                    unreachable: true,
                    no_engine: false,
                    message: "the engine has not answered stop yet".to_string(),
                })
            }
            Err(message) => {
                return Err(StartRefusal {
                    unreachable: false,
                    no_engine: false,
                    message,
                })
            }
        }
        self.analyzer
            .set_position(&position)
            .await
            .map_err(|e| StartRefusal {
                unreachable: false,
                no_engine: false,
                message: format!("Position setting failed: {e}"),
            })?;
        self.start_infinite_locked().await
    }

    /// 進行中の起動を待ってから `search_turn` を取る。エンジンが無ければ断る。
    ///
    /// **`wait_started` を通った後に対局へ貸されることがある**（`Lender`）。貸した側は `search_turn` を持って決め、
    /// 載せ直す起動を始めてから離すので、ここで載っていなくて起動が進んでいれば、それを待ち直す
    async fn turn_with_engine(&self) -> Result<tokio::sync::MutexGuard<'_, ()>, StartRefusal> {
        loop {
            self.analyzer.wait_started().await;
            let turn = self.search_turn.lock().await;
            if self.analyzer.has_engine().await {
                return Ok(turn);
            }
            if !self.analyzer.is_starting() {
                return Err(StartRefusal {
                    unreachable: false,
                    no_engine: true,
                    message: "the analysis engine is not running".to_string(),
                });
            }
        }
    }

    /// 覚えた局面で検討を始める。`search_turn` を持って呼ぶこと
    async fn start_infinite_locked(&self) -> Result<String, StartRefusal> {
        // 検討と詰み探索は同時に走らせない。始める側が相手を終わらせる（AC-M5）
        self.mate.stop().await;

        // **セッションを先に登録する。** 後にすると、走らせている間だけ
        // 「走っていない」に見える
        let session_id = self.take_session().await.map_err(|message| {
            log::warn!(target: LOGT, "start_analysis: rejected: {message}");
            StartRefusal {
                unreachable: false,
                no_engine: false,
                message,
            }
        })?;

        log::debug!(target: LOGT, "start_analysis: requested");

        let result_rx = match self.analyzer.start_infinite_analysis().await {
            Ok(rx) => rx,
            Err(e) => {
                log::error!(
                    target: LOGT,
                    "start_analysis: analyzer failed: {:?}",
                    e
                );
                self.release_session(&session_id).await;
                return Err(StartRefusal {
                    no_engine: false,
                    // 線に届かなかった回。エンジンが答えていない
                    unreachable: matches!(
                        e,
                        EngineError::CommunicationFailed(_) | EngineError::Timeout(_)
                    ),
                    message: format!("Failed to start infinite analysis: {e}"),
                });
            }
        };

        log::info!(
            target: LOGT,
            "start_analysis: ok session_id={}",
            session_id
        );

        self.start_result_forwarding(&session_id, result_rx).await;
        Ok(session_id)
    }

    async fn start_result_forwarding(
        &self,
        session_id: &str,
        receiver: mpsc::UnboundedReceiver<AnalysisStreamItem>,
    ) {
        let sessions_clone = Arc::clone(&self.active_sessions);
        let events_clone = Arc::clone(&self.events);
        let session_id_clone = session_id.to_string();

        tokio::spawn(async move {
            Self::forward_results_to_ui(events_clone, sessions_clone, session_id_clone, receiver)
                .await;
        });
    }

    /// 解析の結果をフロントへ流す。
    ///
    /// **セッションが消えたら流さない。** 消えたセッションの結果は誰のセッションでもない。受け取りは続ける——
    /// `receiver` を落としても `run_infinite_search` が配り先を失うだけで、得るものが無い
    async fn forward_results_to_ui(
        events: Arc<RwLock<Arc<dyn AnalysisEventSink>>>,
        sessions: Arc<RwLock<HashMap<String, AnalysisSession>>>,
        session_id: String,
        mut receiver: mpsc::UnboundedReceiver<AnalysisStreamItem>,
    ) {
        while let Some(item) = receiver.recv().await {
            match item {
                AnalysisStreamItem::Update(result) => {
                    if !sessions.read().await.contains_key(&session_id) {
                        continue;
                    }
                    let update = AnalysisUpdate {
                        session_id: session_id.clone(),
                        result,
                    };
                    Self::emit_to(&events, AnalysisEvent::Update(update)).await;
                }
                // **セッションを消してから知らせる。** 知らせてから消すと、受け取ったフロントの次の
                // 開始が `take_session` に断られる区間ができる。
                //
                // セッションが無いなら `stop` の答え（止める経路はセッションを消してから `stop` を送る）
                AnalysisStreamItem::Finished(result) => {
                    if sessions.write().await.remove(&session_id).is_some() {
                        let update = AnalysisUpdate {
                            session_id: session_id.clone(),
                            result,
                        };
                        Self::emit_to(&events, AnalysisEvent::Complete(update)).await;
                    }
                }
            }
        }

        // **セッションごと消す。** 居ること自体が「走っている」なので、
        // 終わったセッションを残すと `take_session` が以後ずっと断る。
        //
        // プロセスが終わった回もここを通る。フロントへの知らせは `watch_engine_end` が持つ
        sessions.write().await.remove(&session_id);
        log::debug!(
            target: LOGT,
            "forward_results: ended session_id={}",
            session_id
        );
    }

    /// 停止の結末を知らせる。**答えが無ければ、遅れて来た答えも見張る。**
    ///
    /// 通知を応答より先に出す。フロントは応答を受けた時点で語を `応答なし` にできる
    ///
    /// `request` は停止を始めた時点の番号。**通知の時点で読まない**——待っている間に
    /// 起動し直すと、古いプロセスの待ちが新しいプロセスを名乗る
    async fn report_stop(&self, outcome: StopOutcome, request: Request) {
        if outcome != StopOutcome::Unanswered {
            return;
        }
        let unresponsive = EngineUnresponsive {
            request,
            reason: UnresponsiveReason::NoAnswer,
            last_output: self.analyzer.recent_output().await,
        };
        Self::emit_to(
            &self.events,
            AnalysisEvent::EngineUnresponsive(unresponsive),
        )
        .await;

        let answered = self.analyzer.watch_answered();
        let events = Arc::clone(&self.events);
        tokio::spawn(async move {
            answered.await;
            log::info!(target: LOGT, "engine answered stop late request={request}");
            Self::emit_to(
                &events,
                AnalysisEvent::EngineAnswered(EngineAnswered { request }),
            )
            .await;
        });
    }

    /// 今の宛先へ1件流す。**宛先のロックを握ったまま流さない**
    async fn emit_to(events: &RwLock<Arc<dyn AnalysisEventSink>>, event: AnalysisEvent) {
        let sink = Arc::clone(&*events.read().await);
        sink.emit(event);
    }

    /// 解析を止める。
    ///
    /// **`session_id` を省くとセッションを全部空ける。** 呼び出し側がセッションの ID を持てない場面
    /// （画面を閉じた後の後始末）は指せないので、この形が要る。
    ///
    /// `by` は**どの経路から撃ったか**。ログにだけ出る（意味と値は `stop_all_sessions`）。
    ///
    /// **どちらの分岐でも、セッションは止めるより先に消える。** 指した側の `Err` は2種類——
    /// 照合に落ちた回（`active_sessions` に居るのが別のセッションなので**セッションは残る**）と、
    /// セッションを消した後にエンジンの停止が落ちた回（**セッションは空**）。省いた側の `Err` は後者だけ。
    /// **フロントからこの2つは区別できない**
    /// （→ `docs/state-transitions/analysis.md` ※12）。
    pub async fn stop_analysis_impl(
        &self,
        session_id: Option<String>,
        by: Option<String>,
    ) -> Result<StopOutcome, String> {
        // 呼び出し側が名乗らなかったときの既定。**名乗った回と区別できるようにしておく。**
        //
        let by = by.as_deref().unwrap_or("unnamed");
        let _turn = self.search_turn.lock().await;

        if let Some(id) = session_id {
            self.stop_session(&id, by).await
        } else {
            self.stop_all_sessions(by).await
        }
    }

    // ===  session === //

    async fn stop_session(&self, session_id: &str, by: &str) -> Result<StopOutcome, String> {
        log::info!(target: LOGT, "{}", stop_start_line(session_id, by));

        // **他人のセッションは止めない。** `session_id` はフロントから来る任意の文字列で、
        // フロントはエラーの後も `sessionId` を握り続ける
        // （`docs/state-transitions/analysis.md` の ※1）。照合しないと、
        // 前の解析の ID を握ったままの画面が「停止」を撃ったときに
        // **いま走っている別の解析が止まって `Ok` が返る**。
        //
        // **「もう無い」は失敗にしない。** エンジンが落ちると
        // `forward_results_to_ui` がセッションを消す。その知らせと「停止」は行き違うので、
        // `sessionId` を握ったまま「停止」が来る。ここで `Err` にすると
        // 呼び出し側の再開が `catch` に落ち、**解析が始まり直さない**。
        // 要求は「止まっていること」で、セッションが無いならその要求は満たせている
        // （`EngineAnalyzer::stop_analysis` と同じ立場）。
        {
            let mut sessions = self.active_sessions.write().await;
            match sessions.remove(session_id) {
                Some(_) => {}
                None if sessions.is_empty() => {
                    log::debug!(
                        target: LOGT,
                        "stop_session: already gone id='{}'",
                        shown(session_id, MAX_SUMMARY_LEN)
                    );
                }
                // 別のセッションが走っている。撃った側のものではないので触らない
                None => {
                    log::warn!(
                        target: LOGT,
                        "stop_session: not the running one id='{}'",
                        shown(session_id, MAX_SUMMARY_LEN)
                    );
                    return Err(format!(
                        "unknown analysis session: {}",
                        shown(session_id, MAX_SUMMARY_LEN)
                    ));
                }
            }
        }

        let request = self.analyzer.started_by().await;
        let outcome = self.analyzer.stop_analysis().await.map_err(|e| {
            log::error!(target: LOGT, "stop_session: analyzer stop failed: {e}");
            format!("Failed to stop analysis: {e}")
        })?;
        self.report_stop(outcome, request).await;

        log::info!(
            target: LOGT,
            "stop_session: {outcome:?} session_id='{}'",
            shown(session_id, MAX_SUMMARY_LEN)
        );
        Ok(outcome)
    }

    /// セッションを全部空ける。
    ///
    /// `by` は**どの経路から撃ったか**。フロントの `stop_analysis` が名乗った値、
    /// `shutdown_engine` からの `"shutdown"`、名乗らなかった回の `"unnamed"`
    /// （`stop_analysis_impl`）の3通り。閉じた画面から来た停止は、失敗しても
    /// 利用者にも開発者にも出せない（出す先の画面がもう無い）ので、
    /// **セッションが在ったのかどうかを後から言えるのはこのログだけ**。
    /// エンジンの入れ替えで空いた回や利用者が押した停止と字面が同じだと、
    /// セッションが残って解析が断られる不具合を追う人が取り違える。
    async fn stop_all_sessions(&self, by: &str) -> Result<StopOutcome, String> {
        log::info!(target: LOGT, "stop_all_sessions: start by={by}");

        let cleared: Vec<String> = self
            .active_sessions
            .write()
            .await
            .drain()
            .map(|(id, _)| id)
            .collect();
        log::info!(
            target: LOGT,
            "stop_all_sessions: by={} cleared {} session(s) {:?}",
            by,
            cleared.len(),
            cleared
        );

        let request = self.analyzer.started_by().await;
        let outcome = self.analyzer.stop_analysis().await.map_err(|e| {
            log::error!(
                target: LOGT,
                "stop_all_sessions: by={} analyzer stop failed: {:?}",
                by,
                e
            );
            format!("Failed to stop all analysis: {e}")
        })?;
        self.report_stop(outcome, request).await;

        log::info!(target: LOGT, "stop_all_sessions: {outcome:?} by={by}");
        Ok(outcome)
    }
}

/// 止まっている検討のエンジンを、同じ設定の対局へ貸す。貸したら裏で載せ直す（`refill`）。
/// 検討中（セッションがある）か、開始と停止の途中（`search_turn` を誰かが持っている）なら貸さない
impl Lender for EngineBridge {
    fn lend<'a>(
        self: Arc<Self>,
        origin: &'a Origin,
        fits: &'a (dyn Fn(&Parked) -> bool + Send + Sync),
    ) -> Pin<Box<dyn Future<Output = Option<Parked>> + Send + 'a>> {
        Box::pin(async move {
            let (parked, refill) = {
                // **待たない。** 止めの答えを待っている間に取りに行くと、対局の開始がその上限まで延びる
                let Ok(_turn) = self.search_turn.try_lock() else {
                    return None;
                };
                if !self.active_sessions.read().await.is_empty() {
                    return None;
                }
                self.analyzer.lend_idle(origin, fits).await?
            };
            let bridge = Arc::clone(&self);
            tokio::spawn(async move { bridge.refill(refill).await });
            Some(parked)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::logging::LOG_FILE_BUDGET;

    /// セッションの出し入れだけを見る。**エンジンのプロセスは要らない。**
    ///
    /// 起動しないと `analyzer` の側は動かないが、`take_session` /
    /// `release_session` は `active_sessions` しか触らないので、
    /// ここだけを回せる。回さないと、セッションを閉じ忘れる経路が素通りする。
    ///
    /// **停止まで通す検査も回せる。** `analyzer.stop_analysis()` は
    /// エンジンが居なければ `Ok` に落ちる（`analyzer.rs`）ので、セッションの出入りだけが残る。
    /// 裏を返すと、**ここで見えるのはセッションの一覧だけ**——エンジンに `stop` が届いたかは
    /// どのテストも見ていない。
    fn bridge() -> EngineBridge {
        let registry = Arc::new(EngineRegistry::new());
        EngineBridge::new(Arc::clone(&registry), Arc::new(EnginePool::new(registry)))
    }

    /// 2本目を断ること。
    ///
    /// 断らないと、探索中のエンジンへ2本目の `go` が出る
    /// （USI は探索中の `position` / `go` を認めない）
    #[tokio::test]
    async fn a_second_analysis_is_refused_while_one_holds_the_seat() {
        let bridge = bridge();

        let first = bridge.take_session().await;
        assert!(first.is_ok());

        let second = bridge.take_session().await;
        assert!(second.is_err(), "既に走っているのに2本目を登録できている");
    }

    /// 返せば次が取れること。**返す呼び出しが抜けると解析が二度と始まらない**
    #[tokio::test]
    async fn releasing_the_seat_lets_the_next_analysis_in() {
        let bridge = bridge();

        let id = bridge.take_session().await.unwrap();
        bridge.release_session(&id).await;

        assert!(
            bridge.take_session().await.is_ok(),
            "返したのに次が取れない"
        );
    }

    /// フロントが名乗る `by` が、ログの行を偽造したり予算を流し切ったりしないこと。
    ///
    /// **IPC の境界は素の文字列。** TS 側の型（`SessionReleasePoint`）は値の集合が閉じているが、
    /// `invoke` はその型を持って来ない。ここが素通しだと、1回の呼びで
    /// `LOG_FILE_BUDGET` を何周もでき、**セッションが残る不具合を追う唯一の記録**
    /// （セッションが在ったのかどうか）をその1本で流し切れる。改行も同じ1本で通る。
    ///
    /// 同じ形は `registry` が
    /// `the_registry_lines_cannot_rotate_the_log_or_forge_a_line` で押さえている。
    #[tokio::test]
    async fn the_release_point_cannot_rotate_the_log_or_forge_a_line() {
        /// 1行が予算のうち占めてよい割合の逆数
        const SHARE: u128 = 50;

        // 潰されず（制御文字ではない）、UTF-8 でいちばん重い4バイト文字
        let heavy = "\u{10ffff}".repeat(LOG_FILE_BUDGET as usize / 4);
        let forged = "unmount\n[ERROR] forged";

        // **本番が組む行そのものを測る。** `shown` を直に呼ぶと、入口の潰しを
        // 外す変異が素通りする（`engine::registry` の兄弟と同じ形）。
        for raw in [heavy.as_str(), forged] {
            for line in [stop_start_line(raw, "unmount"), stop_start_line("s1", raw)] {
                assert!(
                    !line.contains('\n'),
                    "改行が通っている。偽のログ行を1本作れる: {line:.40}"
                );
                assert!(
                    line.len() as u128 * SHARE <= LOG_FILE_BUDGET,
                    "1回の停止が予算の1/{SHARE} を超える（{} バイト）",
                    line.len()
                );
            }
        }

        // **実在する `session_id` が切れないこと**（＝上限の下側）。切れると、
        // どのセッションを止めたのかがログから読めなくなる。
        let real = new_session_id();
        assert!(
            !stop_start_line(&real, "unmount").contains('…'),
            "実在する session_id が切れている: {real}"
        );
    }

    /// 起こし直しが、残っているセッションを捨てること。
    ///
    /// **フロントの後始末を当てにできない経路が在る**——ワークスペースの切り替えは
    /// webview をリロードするので、React の cleanup が1つも走らないままセッションが残る
    /// （クラッシュでも同じ）。残ると以後の `take_session` が全部断り、
    /// 利用者には「▶ を押しても何も起きない」としか見えない。
    ///
    /// **実行ファイルは渡さない。** 起動は落ちてよく、見たいのはセッションが空くことだけ
    /// ——セッションを捨てるのは起動を試みる前でなければならない。
    #[tokio::test]
    async fn starting_the_engine_drops_a_seat_that_outlived_the_screen() {
        let bridge = bridge();

        let stale = bridge.take_session().await.unwrap();
        assert!(!stale.is_empty());

        // 起動そのものは落ちる（実行ファイルが無い）。それでよい。
        let _ = bridge
            .start_analysis_engine_impl("/nonexistent/engine".to_string(), StartInput::default(), 1)
            .await;

        assert!(
            bridge.take_session().await.is_ok(),
            "起こし直したのに、画面より長生きしたセッションが残っている"
        );
    }

    /// セッションがもう無いときの「停止」を失敗にしないこと。
    ///
    /// エンジンが落ちると `forward_results_to_ui` がセッションを消す。その知らせと「停止」は
    /// 行き違うので、`sessionId` を握ったまま「停止」が来る。ここで `Err` に
    /// すると、呼び出し側の再開が `catch` に落ちて**解析が始まり直さない**。
    /// 利用者から見ると「解析中」の表示が無言で「停止中」に変わる。
    ///
    /// 要求は「止まっていること」で、セッションが無いならその要求は満たせている。
    #[tokio::test]
    async fn stopping_a_session_that_is_already_gone_succeeds() {
        let bridge = bridge();

        let id = bridge.take_session().await.unwrap();
        bridge.release_session(&id).await;

        assert!(
            bridge.stop_session(&id, "test").await.is_ok(),
            "もう無いセッションの停止が失敗している。再開の経路が catch に落ちる"
        );
    }

    /// 走っているセッションを名指しで止めたら、次の検討が入れる
    #[tokio::test]
    async fn stopping_the_running_session_by_name_frees_the_seat() {
        let bridge = bridge();

        let id = bridge.take_session().await.unwrap();
        assert!(bridge.stop_session(&id, "test").await.is_ok());

        assert!(
            bridge.take_session().await.is_ok(),
            "止めたセッションが残り、次の検討が断られている"
        );
    }

    /// 知らない ID で他人の解析を止めないこと。
    ///
    /// `session_id` はフロントから来る任意の文字列。照合しないと、
    /// 前の解析の ID を握ったままの画面が「停止」を撃ったときに、
    /// **いま走っている別の解析が止まって `Ok` が返る**
    #[tokio::test]
    async fn stopping_an_unknown_session_does_not_touch_the_running_one() {
        let bridge = bridge();
        let mine = bridge.take_session().await.unwrap();

        let refused = bridge.stop_session("someone-elses-id", "test").await;
        assert!(refused.is_err(), "知らない ID が成功している");

        assert!(
            bridge.take_session().await.is_err(),
            "知らない ID で走っているセッションが消えてしまった"
        );
        bridge.release_session(&mine).await;
    }

    /// `session_id` を省いた停止がセッションを空けること。**見ているのはセッションの一覧だけ**（→ `bridge`）。
    ///
    /// **セッションの ID を持てない呼び出し側が居る。** 画面を閉じた後の後始末は、
    /// 握っている ID がいまのセッションとずれていることがあるので指せない
    /// （指すと上の照合に断られてセッションが残る）。この形が空けられなくなると、
    /// 以降の解析が全部「Analysis already running」で断られ、
    /// エンジンを起こし直すまで戻れない。
    #[tokio::test]
    async fn stopping_without_naming_a_session_empties_the_seat() {
        let bridge = bridge();

        bridge.take_session().await.unwrap();

        assert!(
            bridge.stop_analysis_impl(None, None).await.is_ok(),
            "エンジンが居ないときの停止が失敗している"
        );
        assert!(
            bridge.take_session().await.is_ok(),
            "指さない停止の後もセッションが埋まったまま"
        );
    }

    /// 指した停止が、公開している関数でも他人のセッションを触らないこと。
    ///
    /// 照合しているのは `stop_session` だが、**外から通るのは
    /// `stop_analysis_impl`**。ここを通さずに検査していると、
    /// 「`session_id` はログにだけ使い、常に全部止める」に書き換えても緑のまま通る。
    /// そのとき、古い `sessionId` を握った画面の停止が、
    /// **いま走っている別の解析を黙って殺す**。
    #[tokio::test]
    async fn stopping_by_a_stale_name_does_not_touch_the_running_one() {
        let bridge = bridge();
        let mine = bridge.take_session().await.unwrap();

        let refused = bridge
            .stop_analysis_impl(Some("someone-elses-id".to_string()), None)
            .await;
        assert!(refused.is_err(), "知らない ID が成功している");

        assert!(
            bridge.take_session().await.is_err(),
            "知らない ID で走っているセッションが消えてしまった"
        );
        bridge.release_session(&mine).await;
    }

    /// 探索とプロセスの終わりが、フロントへ届くこと。
    ///
    /// **見ているのは台本（実プロセス）を通した宛先の記録。** `stop` を送った回と
    /// 送っていない回で知らせが分かれることが要で、セッションの一覧だけを見ても区別できない。
    #[cfg(unix)]
    mod endings {
        use super::*;
        use crate::engine::pool::Role;
        use crate::engine::registry::script::place_script;
        use std::sync::Mutex;
        use std::time::Instant;
        use tokio_util::sync::CancellationToken;

        #[derive(Default)]
        struct Recorded(Mutex<Vec<AnalysisEvent>>);

        impl AnalysisEventSink for Recorded {
            fn emit(&self, event: AnalysisEvent) {
                self.0.lock().expect("記録").push(event);
            }
        }

        impl Recorded {
            fn completes(&self) -> usize {
                let events = self.0.lock().expect("記録");
                events
                    .iter()
                    .filter(|e| matches!(e, AnalysisEvent::Complete(_)))
                    .count()
            }

            fn exits(&self) -> Vec<EngineExited> {
                let events = self.0.lock().expect("記録");
                events
                    .iter()
                    .filter_map(|e| match e {
                        AnalysisEvent::EngineExited(exited) => Some(exited.clone()),
                        _ => None,
                    })
                    .collect()
            }

            fn unresponsive(&self) -> Vec<EngineUnresponsive> {
                let events = self.0.lock().expect("記録");
                events
                    .iter()
                    .filter_map(|e| match e {
                        AnalysisEvent::EngineUnresponsive(u) => Some(u.clone()),
                        _ => None,
                    })
                    .collect()
            }

            fn answered(&self) -> Vec<EngineAnswered> {
                let events = self.0.lock().expect("記録");
                events
                    .iter()
                    .filter_map(|e| match e {
                        AnalysisEvent::EngineAnswered(a) => Some(a.clone()),
                        _ => None,
                    })
                    .collect()
            }

            fn updates(&self) -> usize {
                let events = self.0.lock().expect("記録");
                events
                    .iter()
                    .filter(|e| matches!(e, AnalysisEvent::Update(_)))
                    .count()
            }
        }

        /// `go` の答えだけを差し替える台本。`stop` には `bestmove` で、`quit` には終了で答える
        fn script(on_go: &str, on_position: &str) -> String {
            script_with(on_go, on_position, "echo 'bestmove 7g7f'", "exit 0")
        }

        /// 受けた行を `seen.log` に残す台本（cwd は実行ファイルのフォルダ）
        fn script_with(on_go: &str, on_position: &str, on_stop: &str, on_quit: &str) -> String {
            format!(
                r#"while read line; do
  echo "$line" >> seen.log
  case "$line" in
    usi) printf 'id name Script\nusiok\n' ;;
    isready) echo readyok ;;
    position*) {on_position} ;;
    go*) echo 'info depth 1 multipv 1 score cp 10 pv 7g7f'; {on_go} ;;
    stop) {on_stop} ;;
    quit) {on_quit} ;;
  esac
done"#
            )
        }

        async fn started(
            name: &str,
            on_go: &str,
            on_position: &str,
            request: Request,
        ) -> (EngineBridge, Arc<Recorded>, std::path::PathBuf) {
            started_as(name, &script(on_go, on_position), request).await
        }

        async fn started_as(
            name: &str,
            body: &str,
            request: Request,
        ) -> (EngineBridge, Arc<Recorded>, std::path::PathBuf) {
            let dir = test_support::dir::temp_dir(name);
            let path = place_script(&dir, "engine.sh", body).await;
            let bridge = bridge();
            let recorded = Arc::new(Recorded::default());
            bridge.set_events(Arc::clone(&recorded) as _).await;
            bridge
                .start_analysis_engine_impl(
                    path.to_str().expect("パス").to_string(),
                    StartInput::default(),
                    request,
                )
                .await
                .expect("起動できる");
            (bridge, recorded, dir)
        }

        async fn wait_until(what: &str, condition: impl Fn() -> bool) {
            for _ in 0..500 {
                if condition() {
                    return;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            panic!("上限内に起きない: {what}");
        }

        /// 少し待っても起きないことを見るときの幅。起きるなら `wait_until` の1周で着く長さ
        const QUIET: Duration = Duration::from_millis(300);

        /// 対局へ貸す先として登録した検討を `body` の台本で起こす。返すのは検討・プール・宛先の記録・フォルダ・台本のパス
        async fn lending(
            name: &str,
            body: &str,
        ) -> (
            Arc<EngineBridge>,
            Arc<EnginePool>,
            Arc<Recorded>,
            std::path::PathBuf,
            String,
        ) {
            let dir = test_support::dir::temp_dir(name);
            let path = place_script(&dir, "engine.sh", body).await;
            let path = path.to_str().expect("パス").to_string();
            let registry = Arc::new(EngineRegistry::new());
            let pool = Arc::new(EnginePool::new(Arc::clone(&registry)));
            let bridge = Arc::new(EngineBridge::new(registry, Arc::clone(&pool)));
            let lender: Arc<dyn Lender> = Arc::clone(&bridge) as Arc<dyn Lender>;
            pool.set_lender(Arc::downgrade(&lender));
            let recorded = Arc::new(Recorded::default());
            bridge.set_events(Arc::clone(&recorded) as _).await;
            bridge
                .start_analysis_engine_impl(path.clone(), StartInput::default(), 1)
                .await
                .expect("起動できる");
            (bridge, pool, recorded, dir, path)
        }

        async fn game_origin(path: &str) -> Origin {
            Origin::read(path, None, None, None, Duration::from_secs(1)).await
        }

        async fn held(bridge: &EngineBridge) -> Option<String> {
            bridge.analyzer.held().read().await.clone()
        }

        /// `isready` の2回目でだけ黙って終わる台本（対局へ貸して合わせ直すと、送られた側が落ちる）
        fn ends_at_second_ready() -> String {
            script_with(":", ":", "echo 'bestmove 7g7f'", "exit 0").replace(
                "isready) echo readyok ;;",
                "isready) n=$((n+1)); if [ $n -ge 2 ]; then exit 3; fi; echo readyok ;;",
            )
        }

        /// 止まっている検討のエンジンは同じ設定の対局へ貸し、検討は別のプロセスで載せ直す。
        /// 貸したプロセスが対局の中で落ちても、検討のエンジンが終わったとは知らせない
        #[tokio::test]
        async fn an_idle_analysis_engine_is_lent_to_a_game_and_another_is_started() {
            let (bridge, pool, recorded, dir, path) =
                lending("bridge-lend", &ends_at_second_ready()).await;
            let first = held(&bridge).await.expect("載っている");

            let lent = pool
                .take(Role::Game, &game_origin(&path).await, |_| true)
                .await
                .expect("対局へ貸す");
            assert_eq!(lent.process.id, first);

            for _ in 0..500 {
                if held(&bridge).await.is_some() {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            let second = held(&bridge)
                .await
                .expect("検討のエンジンを載せ直していない");
            assert_ne!(second, first, "貸したプロセスを検討にも残している");
            bridge
                .start_analysis_impl("startpos".to_string())
                .await
                .expect("載せ直したエンジンで読める");

            let _ = pool
                .refit(
                    lent,
                    Role::Game,
                    vec![],
                    Some(Instant::now() + Duration::from_secs(2)),
                    &CancellationToken::new(),
                )
                .await;
            tokio::time::sleep(QUIET).await;
            assert!(
                recorded.exits().is_empty(),
                "対局へ貸したプロセスの終わりを、検討のエンジンの終わりとして知らせた"
            );
            bridge.shutdown_engine_impl(2).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 検討中と、重い値が合わないときは貸さない。止めた後は貸す
        #[tokio::test]
        async fn a_searching_or_unfit_analysis_engine_is_not_lent() {
            let (bridge, pool, _recorded, dir, path) =
                lending("bridge-lend-busy", &script(":", ":")).await;
            let first = held(&bridge).await.expect("載っている");
            let origin = game_origin(&path).await;

            assert!(
                pool.take(Role::Game, &origin, |_| false).await.is_none(),
                "重い値の合わないプロセスを貸した"
            );
            bridge
                .start_analysis_impl("startpos".to_string())
                .await
                .expect("始まる");
            assert!(
                pool.take(Role::Game, &origin, |_| true).await.is_none(),
                "検討中のプロセスを貸した"
            );
            assert!(
                bridge
                    .analyzer
                    .lend_idle(&origin, &|_| true)
                    .await
                    .is_none(),
                "探索中のプロセスを貸した（セッションを空けても探索は止まらない）"
            );
            assert_eq!(held(&bridge).await, Some(first.clone()));

            bridge.stop_analysis_impl(None, None).await.expect("止まる");
            let lent = pool
                .take(Role::Game, &origin, |_| true)
                .await
                .expect("止めた後は貸す");
            assert_eq!(lent.process.id, first);
            pool.registry().shutdown(&lent.process.id).await;
            bridge.shutdown_engine_impl(2).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 載せ直している間に来た開始は、エンジンが無いと断らずに載せ直しを待つ。
        /// `wait_started` を通って `search_turn` を待っている間に貸された開始も、`wait_started` からやり直す
        #[tokio::test]
        async fn a_start_during_the_refill_waits_for_it() {
            let body = script(":", ":").replace(
                "isready) echo readyok ;;",
                "isready) if [ -f started ]; then sleep 1; fi; touch started; echo readyok ;;",
            );
            let (bridge, _pool, _recorded, dir, path) = lending("bridge-lend-wait", &body).await;
            let origin = game_origin(&path).await;

            // 貸す側（`Lender`）と同じく `search_turn` を持って貸す。開始はその前に `wait_started` を通って待っている
            let turn = bridge.search_turn.lock().await;
            let starting = tokio::spawn({
                let bridge = Arc::clone(&bridge);
                async move { bridge.start_analysis_impl("startpos".to_string()).await }
            });
            tokio::time::sleep(Duration::from_millis(100)).await;
            let (_lent, refill) = bridge
                .analyzer
                .lend_idle(&origin, &|_| true)
                .await
                .expect("対局へ貸す");
            tokio::spawn({
                let bridge = Arc::clone(&bridge);
                async move { bridge.refill(refill).await }
            });
            drop(turn);

            starting
                .await
                .expect("返る")
                .expect("載せ直しを待たずに断った");
            bridge.shutdown_engine_impl(2).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 載せ直せなければ、検討のエンジンが終わったと貸す前の番号で知らせ、開始はエンジンが無いと断る
        #[tokio::test]
        async fn a_failed_refill_is_reported_as_the_engine_ending() {
            let body = format!(
                "if [ -f started ]; then exit 3; fi\ntouch started\n{}",
                script(":", ":")
            );
            let (bridge, pool, recorded, dir, path) = lending("bridge-lend-fail", &body).await;
            pool.take(Role::Game, &game_origin(&path).await, |_| true)
                .await
                .expect("対局へ貸す");

            wait_until("終わりを知らせる", || !recorded.exits().is_empty()).await;
            assert_eq!(recorded.exits()[0].request, 1);
            let refused = bridge
                .start_analysis_impl("startpos".to_string())
                .await
                .expect_err("エンジンが無いのに始めた");
            assert!(refused.no_engine);
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 局面を受けて読む開始は、前の検討を止めてから次の局面で読む。セッションを返し忘れても断られない
        #[tokio::test]
        async fn a_start_with_a_position_supersedes_the_running_analysis() {
            let (bridge, _recorded, dir) = started("bridge-supersede", ":", ":", 1).await;

            let first = bridge
                .start_analysis_impl("startpos".to_string())
                .await
                .expect("始まる");
            let second = bridge
                .start_analysis_impl("startpos moves 7g7f".to_string())
                .await
                .expect("前の検討を止めて始まる");

            assert_ne!(first, second);
            let held: Vec<String> = bridge
                .active_sessions
                .read()
                .await
                .keys()
                .cloned()
                .collect();
            assert_eq!(held, vec![second], "前のセッションが残っている");
            // 台本は受けた行を書いてから答えるので、`go` を書いた後でも記録が遅れて届く
            let next_line = "position sfen startpos moves 7g7f";
            let seen = || std::fs::read_to_string(dir.join("seen.log")).unwrap_or_default();
            wait_until("次の局面の行", || {
                seen().lines().any(|l| l == next_line)
            })
            .await;
            let seen = seen();
            let lines: Vec<&str> = seen.lines().collect();
            let stop = lines
                .iter()
                .position(|l| *l == "stop")
                .expect("stop を書いた");
            let next = lines
                .iter()
                .position(|l| *l == next_line)
                .unwrap_or_else(|| panic!("次の局面を書いていない: {lines:?}"));
            assert!(stop < next, "止める前に次の局面を書いた: {lines:?}");

            bridge.shutdown_engine_impl(2).await.expect("外せる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 検討の途中で軽い値だけを変えて起動し直しても、探索を止めてから同じプロセスを使う
        #[tokio::test]
        async fn a_light_value_change_during_analysis_keeps_the_engine() {
            let (bridge, _recorded, dir) = started("bridge-light-change", ":", ":", 1).await;
            bridge
                .start_analysis_impl("startpos".to_string())
                .await
                .expect("始まる");
            let before = bridge.analyzer.process_ids().await;

            let threads = StartInput {
                values: vec![SetOptionValue {
                    name: "Threads".to_string(),
                    value: "2".to_string(),
                }],
                ..StartInput::default()
            };
            let path = dir.join("engine.sh").to_string_lossy().into_owned();
            bridge
                .start_analysis_engine_impl(path, threads, 2)
                .await
                .expect("起動できる");

            assert_eq!(
                bridge.analyzer.process_ids().await,
                before,
                "探索中のプロセスを落として起こし直した"
            );
            bridge.shutdown_engine_impl(3).await.expect("外せる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// エンジンが動いていなければ、断りの文を出さない形（`no_engine`）で断る
        #[tokio::test]
        async fn a_start_without_an_engine_is_refused_as_no_engine() {
            let refusal = bridge()
                .start_analysis_impl("startpos".to_string())
                .await
                .expect_err("エンジンが無い");
            assert!(refusal.no_engine, "{refusal:?}");
            assert!(!refusal.unreachable, "{refusal:?}");
        }

        /// 起動している途中のエンジンには、起動が終わるのを待ってから読む
        #[tokio::test]
        async fn a_start_waits_for_the_engine_being_started() {
            let dir = test_support::dir::temp_dir("bridge-wait-start");
            let body = script(":", ":").replace(
                "isready) echo readyok ;;",
                "isready) sleep 1; echo readyok ;;",
            );
            let path = place_script(&dir, "engine.sh", &body).await;
            let bridge = Arc::new(bridge());
            let starting = {
                let bridge = Arc::clone(&bridge);
                let path = path.to_str().expect("パス").to_string();
                tokio::spawn(async move {
                    bridge
                        .start_analysis_engine_impl(path, StartInput::default(), 1)
                        .await
                })
            };
            wait_until("起動が始まる", || dir.join("seen.log").exists()).await;

            bridge
                .start_analysis_impl("startpos".to_string())
                .await
                .expect("起動を待ってから始まる");

            starting.await.expect("タスク").expect("起動できる");
            bridge.shutdown_engine_impl(2).await.expect("外せる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// (V3, E9): 頼んでいない `bestmove` は完了で、セッションが空く。
        ///
        /// **セッションが空かないと、次の局面の開始が `take_session` に断られる。**
        #[tokio::test]
        async fn a_search_the_engine_ended_itself_is_reported_and_frees_the_seat() {
            let (bridge, recorded, dir) =
                started("bridge-self-finish", "echo 'bestmove 7g7f'", ":", 1).await;

            let id = bridge
                .start_analysis_impl("startpos".to_string())
                .await
                .expect("始まる");
            wait_until("完了の知らせ", || recorded.completes() == 1).await;

            let events = recorded.0.lock().expect("記録").clone();
            let complete = events.iter().find_map(|e| match e {
                AnalysisEvent::Complete(update) => Some(update.clone()),
                _ => None,
            });
            let complete = complete.expect("完了が記録されている");
            assert_eq!(complete.session_id, id, "どのセッションの完了かが読めない");
            assert_eq!(
                complete.result.candidates.len(),
                1,
                "最後の結果が載っていない"
            );
            assert!(
                bridge.take_session().await.is_ok(),
                "完了したのにセッションが残っている"
            );

            bridge.shutdown_engine_impl(2).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 続けて届いた `info` 行は間隔ごとに最新だけを送り、黙った後に最後の1つを送る
        #[tokio::test]
        async fn a_burst_of_info_lines_is_sent_paced_and_the_last_is_not_held() {
            const LINES: u32 = 500;
            let burst = format!(
                r#"i=2; while [ $i -le {LINES} ]; do echo "info depth $i multipv 1 score cp $i pv 7g7f"; echo "info nps $i"; i=$((i+1)); done"#
            );
            let (bridge, recorded, dir) = started("bridge-paced", &burst, ":", 1).await;

            bridge
                .start_analysis_impl("startpos".to_string())
                .await
                .expect("始まる");
            let last_depth = || {
                let events = recorded.0.lock().expect("記録");
                events.iter().rev().find_map(|e| match e {
                    AnalysisEvent::Update(u) => u.result.candidates.first().and_then(|c| c.depth),
                    _ => None,
                })
            };
            wait_until("最後の行の更新", || last_depth() == Some(LINES)).await;

            let sent = recorded.updates();
            eprintln!("updates sent for {LINES} info lines: {sent}");
            assert!(sent < (LINES / 10) as usize, "間引いていない: {sent} 回");

            bridge.shutdown_engine_impl(2).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// セッションを見る宛先。**知らせが出た時点でセッションが空いていること**を見る
        struct SeatAtComplete {
            sessions: Arc<RwLock<HashMap<String, AnalysisSession>>>,
            empty: Mutex<Option<bool>>,
        }

        impl AnalysisEventSink for SeatAtComplete {
            fn emit(&self, event: AnalysisEvent) {
                if matches!(event, AnalysisEvent::Complete(_)) {
                    let sessions = self
                        .sessions
                        .try_read()
                        .expect("セッションのロックを握ったまま流した");
                    *self.empty.lock().expect("記録") = Some(sessions.is_empty());
                }
            }
        }

        /// 完了を受けたフロントは次の開始を撃つ。**セッションが先に空いていないと、それが断られる**
        #[tokio::test]
        async fn the_seat_is_free_by_the_time_the_completion_is_told() {
            let (bridge, _, dir) =
                started("bridge-complete-order", "echo 'bestmove 7g7f'", ":", 1).await;
            let sink = Arc::new(SeatAtComplete {
                sessions: Arc::clone(&bridge.active_sessions),
                empty: Mutex::new(None),
            });
            bridge.set_events(Arc::clone(&sink) as _).await;

            bridge
                .start_analysis_impl("startpos".to_string())
                .await
                .expect("始まる");
            wait_until("完了の知らせ", || {
                sink.empty.lock().expect("記録").is_some()
            })
            .await;

            assert_eq!(*sink.empty.lock().expect("記録"), Some(true));
            bridge.shutdown_engine_impl(2).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// (V4, E10): `stop` の答えは完了ではない。**完了にすると ■ の後に `検討完了` が出る**
        #[tokio::test]
        async fn the_answer_to_a_stop_is_not_a_completion() {
            let (bridge, recorded, dir) = started("bridge-stop-answer", ":", ":", 1).await;

            let id = bridge
                .start_analysis_impl("startpos".to_string())
                .await
                .expect("始まる");
            wait_until("途中経過", || recorded.updates() >= 1).await;
            bridge
                .stop_analysis_impl(Some(id), None)
                .await
                .expect("止まる");

            tokio::time::sleep(QUIET).await;
            assert_eq!(recorded.completes(), 0, "`stop` の答えを完了と読んでいる");

            bridge.shutdown_engine_impl(2).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// (V3, E12): 探索中に終わったら、起動の番号つきで知らせ、完了とは言わず、セッションを空ける
        #[tokio::test]
        async fn an_engine_that_exits_during_a_search_is_reported_with_its_start() {
            let (bridge, recorded, dir) = started("bridge-exit-search", "exit 1", ":", 7).await;

            bridge
                .start_analysis_impl("startpos".to_string())
                .await
                .expect("始まる");
            wait_until("終了の知らせ", || !recorded.exits().is_empty()).await;

            let exits = recorded.exits();
            assert_eq!(exits.len(), 1);
            assert_eq!(exits[0].request, 7);
            assert!(
                exits[0]
                    .last_output
                    .as_deref()
                    .is_some_and(|o| o.contains("info depth 1")),
                "最後の出力が載っていない: {exits:?}"
            );
            assert_eq!(recorded.completes(), 0, "終了を完了と読んでいる");
            for _ in 0..500 {
                if bridge.active_sessions.read().await.is_empty() {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            assert!(
                bridge.active_sessions.read().await.is_empty(),
                "終わったエンジンのセッションが残っている"
            );

            bridge.shutdown_engine_impl(8).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// (V2, E12): 探索していない間に終わっても知らせる
        #[tokio::test]
        async fn an_engine_that_exits_while_idle_is_reported() {
            let body = r#"while read line; do
  case "$line" in
    usi) printf 'id name Script\nusiok\n' ;;
    isready) echo readyok; (sleep 1; kill -9 $$) & ;;
  esac
done"#;
            let (bridge, recorded, dir) = started_as("bridge-exit-idle", body, 3).await;

            wait_until("終了の知らせ", || !recorded.exits().is_empty()).await;
            assert_eq!(recorded.exits()[0].request, 3);

            bridge.shutdown_engine_impl(4).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// こちらが落とした回は知らせない。**`quit` に答えて `kill` より先に終わるエンジンが要。**
        /// フラグが `kill_engine` まで立たないと、再起動のたびに `エンジン終了` が出る
        #[tokio::test]
        async fn an_engine_we_shut_down_is_not_reported() {
            let (bridge, recorded, dir) = started("bridge-shutdown", ":", ":", 1).await;

            bridge.shutdown_engine_impl(2).await.expect("落とせる");
            tokio::time::sleep(QUIET).await;

            assert!(
                recorded.exits().is_empty(),
                "こちらが落としたのに終了を知らせている"
            );
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// `stop` にも `quit` にも答えない（`research/engines/usi-measurements.md` の固まった形）
        const SILENT: (&str, &str) = (":", ":");

        fn seen(dir: &std::path::Path) -> String {
            std::fs::read_to_string(dir.join("seen.log")).expect("台本の記録")
        }

        /// (V3, E11) AC-9: 答えないと知らせ、**次の局面も `go` も線に出さない**（不変条件2）。
        ///
        /// 出すと、やねうら王はプロセスを殺す以外に抜ける経路が無くなる
        #[tokio::test]
        async fn an_engine_that_does_not_answer_stop_gets_no_next_position() {
            let body = script_with(":", ":", SILENT.0, SILENT.1);
            let (bridge, recorded, dir) = started_as("bridge-no-answer", &body, 5).await;

            let id = bridge
                .start_analysis_impl("startpos".to_string())
                .await
                .expect("始まる");
            let outcome = bridge.stop_analysis_impl(Some(id), None).await;
            assert_eq!(outcome, Ok(StopOutcome::Unanswered));
            let unresponsive = recorded.unresponsive();
            assert_eq!(unresponsive.len(), 1);
            assert_eq!(unresponsive[0].request, 5);
            assert_eq!(unresponsive[0].reason, UnresponsiveReason::NoAnswer);
            assert!(
                unresponsive[0]
                    .last_output
                    .as_deref()
                    .is_some_and(|o| o.contains("info depth 1")),
                "最後の出力が載っていない: {unresponsive:?}"
            );

            // `unanswered` が下りないこと。ストリームを外していると、この間に下りる
            tokio::time::sleep(QUIET).await;
            assert!(
                bridge
                    .start_analysis_impl("startpos".to_string())
                    .await
                    .is_err(),
                "答えていないエンジンへ `go` を通している"
            );
            let lines = seen(&dir);
            assert_eq!(lines.matches("go").count(), 1, "`go` が重なった: {lines}");
            assert_eq!(
                lines.matches("position").count(),
                1,
                "次の局面が線に出た: {lines}"
            );

            // 待ち切った後の停止は書き直さず、すぐ返る。**`応答なし` からの操作が3秒ずつ固まらない**
            let again = tokio::time::timeout(QUIET, bridge.stop_analysis_impl(None, None)).await;
            assert_eq!(again.expect("待ち直している"), Ok(StopOutcome::Unanswered));
            assert_eq!(seen(&dir).matches("stop").count(), 1);

            bridge.shutdown_engine_impl(6).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// (V6, E10) AC-11: 遅れて答えが来たら知らせ、次の局面を通す
        #[tokio::test]
        async fn a_late_answer_lets_the_next_position_through() {
            let body = script_with(":", ":", "(sleep 4; echo 'bestmove 7g7f') &", "exit 0");
            let (bridge, recorded, dir) = started_as("bridge-late-answer", &body, 5).await;

            let id = bridge
                .start_analysis_impl("startpos".to_string())
                .await
                .expect("始まる");
            assert_eq!(
                bridge.stop_analysis_impl(Some(id), None).await,
                Ok(StopOutcome::Unanswered)
            );
            wait_until("遅れた答えの知らせ", || {
                !recorded.answered().is_empty()
            })
            .await;

            assert_eq!(recorded.answered(), vec![EngineAnswered { request: 5 }]);
            assert_eq!(recorded.completes(), 0, "`stop` の答えを完了と読んでいる");
            assert!(
                bridge
                    .start_analysis_impl("startpos".to_string())
                    .await
                    .is_ok(),
                "答えがあったのに次を読ませない"
            );

            bridge.shutdown_engine_impl(6).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// (V6, E13) AC-10: 起動し直すと、`quit` を送らずに落として新しいプロセスへ移る。
        /// 新しいプロセスには前のフラグが残らない
        #[tokio::test]
        async fn restarting_an_unresponsive_engine_kills_it_without_quit() {
            let body = script_with(":", ":", SILENT.0, SILENT.1);
            let (bridge, _, dir) = started_as("bridge-restart-silent", &body, 5).await;
            let id = bridge
                .start_analysis_impl("startpos".to_string())
                .await
                .expect("始まる");
            let path = dir.join("engine.sh");
            let _ = bridge.stop_analysis_impl(Some(id), None).await;

            bridge
                .start_analysis_engine_impl(
                    path.to_str().expect("パス").to_string(),
                    StartInput::default(),
                    6,
                )
                .await
                .expect("起動し直せる");

            assert!(
                !seen(&dir).contains("quit"),
                "答えないエンジンへ `quit` を送っている"
            );
            assert!(
                bridge
                    .start_analysis_impl("startpos".to_string())
                    .await
                    .is_ok(),
                "新しいプロセスに前のフラグが残っている"
            );

            bridge.shutdown_engine_impl(7).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// (V4, E1) AC-60: 落とす要求は、上限まで待ってから `quit` を待たずに落とす
        #[tokio::test]
        async fn shutting_down_during_a_silent_search_ends_the_engine() {
            let body = script_with(":", ":", SILENT.0, SILENT.1);
            let (bridge, _, dir) = started_as("bridge-shutdown-silent", &body, 5).await;
            bridge
                .start_analysis_impl("startpos".to_string())
                .await
                .expect("始まる");

            bridge.shutdown_engine_impl(6).await.expect("落とせる");

            let lines = seen(&dir);
            assert!(lines.contains("stop"), "止めずに落としている: {lines}");
            assert!(!lines.contains("quit"), "`quit` を送っている: {lines}");
            assert!(
                bridge.analyzer.held_end_watch().await.is_none(),
                "プロセスが残っている"
            );
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// `stop` を受けて終わるエンジンは、止まったと答える。**失敗にすると、フロントの再開が
        /// `catch` に落ちる。** 終わったことは終わりの見張りが別に知らせる
        #[tokio::test]
        async fn an_engine_that_exits_on_stop_is_stopped() {
            let body = script_with(":", ":", "exit 0", "exit 0");
            let (bridge, recorded, dir) = started_as("bridge-exit-on-stop", &body, 5).await;

            let id = bridge
                .start_analysis_impl("startpos".to_string())
                .await
                .expect("始まる");
            assert_eq!(
                bridge.stop_analysis_impl(Some(id), None).await,
                Ok(StopOutcome::Stopped)
            );
            wait_until("終了の知らせ", || !recorded.exits().is_empty()).await;

            bridge.shutdown_engine_impl(6).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 即答の `bestmove` を失わない。**`go` の後で積まれた行を捨てると検討中のまま残る**
        #[tokio::test]
        async fn an_instant_bestmove_is_not_lost() {
            for attempt in 0..20 {
                let name = format!("bridge-instant-{attempt}");
                let (bridge, recorded, dir) = started(&name, "echo 'bestmove 7g7f'", ":", 1).await;
                bridge
                    .start_analysis_impl("startpos".to_string())
                    .await
                    .expect("始まる");
                wait_until("完了の知らせ", || recorded.completes() == 1).await;
                bridge.shutdown_engine_impl(2).await.expect("落とせる");
                let _ = std::fs::remove_dir_all(&dir);
            }
        }

        /// (AC-19 の土台) **開始と停止がどの順に重なっても「セッションが無いのに読み続ける」にならない。**
        ///
        /// セッションが空なら、線の最後の `go` の後に `stop` がある
        #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
        async fn a_start_and_a_stop_at_once_leave_no_search_without_a_seat() {
            for attempt in 0..12 {
                let name = format!("bridge-overlap-{attempt}");
                // 実物と同じく、探索していない `stop` には答えない
                let body = script_with(
                    "searching=1",
                    ":",
                    "[ -n \"$searching\" ] && echo 'bestmove 7g7f'; searching=",
                    "exit 0",
                );
                let (bridge, _, dir) = started_as(&name, &body, 1).await;
                let bridge = Arc::new(bridge);

                let start = {
                    let bridge = Arc::clone(&bridge);
                    tokio::spawn(
                        async move { bridge.start_analysis_impl("startpos".to_string()).await },
                    )
                };
                let stop = {
                    let bridge = Arc::clone(&bridge);
                    tokio::spawn(async move { bridge.stop_analysis_impl(None, None).await })
                };
                let _ = start.await.expect("開始のタスク");
                let _ = stop.await.expect("停止のタスク");
                tokio::time::sleep(Duration::from_millis(30)).await;

                let lines = seen(&dir);
                let last_go = lines.rfind("go");
                let last_stop = lines.rfind("stop");
                if bridge.active_sessions.read().await.is_empty() {
                    assert!(
                        last_go.is_none() || last_stop > last_go,
                        "セッションが無いのにエンジンが読み続ける: {lines}"
                    );
                }

                bridge.shutdown_engine_impl(2).await.expect("落とせる");
                let _ = std::fs::remove_dir_all(&dir);
            }
        }

        /// (V2, E15): stdin を読まなくなったら書けないことを知らせる
        #[tokio::test]
        async fn an_engine_that_stops_reading_is_reported_as_unwritable() {
            let body = r#"while read line; do
  case "$line" in
    usi) printf 'id name Script\nusiok\n' ;;
    isready) echo readyok ;;
    usinewgame) sleep 30 ;;
  esac
done"#;
            let (bridge, recorded, dir) = started_as("bridge-unwritable", body, 5).await;

            // パイプを埋める大きさ。書き込みの上限まで待つ
            let big = format!("startpos moves {}", "7g7f ".repeat(400_000));
            assert!(bridge.start_analysis_impl(big).await.is_err());

            wait_until("書けない知らせ", || {
                !recorded.unresponsive().is_empty()
            })
            .await;
            let unresponsive = recorded.unresponsive();
            assert_eq!(unresponsive.len(), 1);
            assert_eq!(unresponsive[0].reason, UnresponsiveReason::Unwritable);

            bridge.shutdown_engine_impl(6).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// (V3, E8) AC-19: 探索中に次の局面で始めても、順は `stop` → 答え → `position` → `go`
        /// （不変条件2。やねうら王はこれを破ると固まる）
        #[tokio::test]
        async fn a_position_during_a_search_goes_out_only_after_the_stop() {
            let (bridge, _, dir) = started("bridge-position-order", ":", ":", 1).await;

            bridge
                .start_analysis_impl("first".to_string())
                .await
                .expect("始まる");
            let id = bridge
                .start_analysis_impl("third".to_string())
                .await
                .expect("前の検討を止めて始まる");
            bridge
                .stop_analysis_impl(Some(id), None)
                .await
                .expect("止まる");
            wait_until("最後の stop が届く", || {
                seen(&dir).matches("stop").count() == 2
            })
            .await;

            let lines = seen(&dir);
            let wire: Vec<&str> = lines
                .lines()
                .filter(|l| l.starts_with("position") || l.starts_with("go") || *l == "stop")
                .collect();
            assert_eq!(
                wire,
                [
                    "position sfen first",
                    "go infinite",
                    "stop",
                    "position sfen third",
                    "go infinite",
                    "stop"
                ],
                "線の順が違う"
            );
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 起動が重なっても、追い越された前の起動が後の起動のエンジンを壊さず、次の局面を読める
        #[tokio::test]
        async fn an_overtaken_start_does_not_erase_the_new_position() {
            let (bridge, _, dir) = started("bridge-start-overlap", ":", ":", 1).await;
            let bridge = Arc::new(bridge);
            let path = dir.join("engine.sh").to_str().expect("パス").to_string();

            let first = {
                let bridge = Arc::clone(&bridge);
                let path = path.clone();
                tokio::spawn(async move {
                    bridge
                        .start_analysis_engine_impl(path, StartInput::default(), 2)
                        .await
                })
            };
            tokio::time::sleep(Duration::from_millis(50)).await;
            bridge
                .start_analysis_engine_impl(path, StartInput::default(), 3)
                .await
                .expect("後の起動は通る");
            let _ = first.await.expect("前の起動のタスク");

            bridge
                .start_analysis_impl("new".to_string())
                .await
                .expect("始まる");
            wait_until("局面が線に出る", || {
                seen(&dir).contains("position sfen new")
            })
            .await;

            bridge.shutdown_engine_impl(4).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 線に届かなかった開始は、断りと区別できる
        #[tokio::test]
        async fn a_start_that_could_not_be_written_says_so() {
            let body = r#"while read line; do
  case "$line" in
    usi) printf 'id name Script\nusiok\n' ;;
    isready) echo readyok ;;
    usinewgame) sleep 30 ;;
  esac
done"#;
            let (bridge, _, dir) = started_as("bridge-start-unreachable", body, 5).await;
            let big = format!("startpos moves {}", "7g7f ".repeat(400_000));

            let refused = bridge.start_analysis_impl(big).await;

            assert!(refused.is_err_and(|e| e.unreachable));
            bridge.shutdown_engine_impl(6).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
        }

        /// 詰将棋エンジンを別のフォルダに置く（検討のエンジンと記録が混ざらない）
        async fn mate_engine(name: &str) -> (String, std::path::PathBuf) {
            let dir = test_support::dir::temp_dir(name);
            let body = script_with(
                "echo 'info depth 1 multipv 1 score cp 1 pv 7g7f'",
                ":",
                "echo 'checkmate timeout'",
                "exit 0",
            );
            let path = place_script(&dir, "mate.sh", &body).await;
            (path.to_str().expect("パス").to_string(), dir)
        }

        fn mate_finished(recorded: &Recorded) -> Vec<MateConclusion> {
            let events = recorded.0.lock().expect("記録");
            events
                .iter()
                .filter_map(|e| match e {
                    AnalysisEvent::MateFinished(f) => Some(f.conclusion.clone()),
                    _ => None,
                })
                .collect()
        }

        /// AC-M5: 詰み探索を始めると検討の探索を先に中断し、検討のエンジンは落とさない
        #[tokio::test]
        async fn a_mate_search_stops_the_analysis_first_and_keeps_its_engine() {
            let (bridge, _recorded, dir) = started("bridge-mate-first", ":", ":", 5).await;
            let (mate, mate_dir) = mate_engine("bridge-mate-first-engine").await;
            bridge
                .start_analysis_impl("startpos".to_string())
                .await
                .expect("始まる");

            bridge
                .start_mate_search_impl(&mate, &StartInput::default(), "startpos".into(), None)
                .await
                .expect("詰み探索が始まる");

            assert!(seen(&dir).contains("stop"), "検討を中断していない");
            assert!(
                bridge.active_sessions.read().await.is_empty(),
                "検討のセッションが残っている"
            );
            wait_until("go mate が届く", || {
                seen(&mate_dir).contains("go mate infinite")
            })
            .await;
            assert!(!seen(&dir).contains("quit"), "検討のエンジンを落とした");

            bridge.stop_mate_search_impl().await;
            // 検討のエンジンは起こし直さずに使える
            bridge
                .start_analysis_impl("startpos".to_string())
                .await
                .expect("検討へ戻れる");
            assert_eq!(seen(&dir).matches("usi\n").count(), 1);
            bridge.shutdown_engine_impl(6).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
            let _ = std::fs::remove_dir_all(&mate_dir);
        }

        /// AC-M5: 検討が `stop` に答えなければ詰み探索を始めず、詰将棋エンジンも起こさない
        #[tokio::test]
        async fn a_mate_search_is_not_started_when_the_analysis_does_not_answer_stop() {
            let body = script_with(":", ":", ":", "exit 0");
            let (bridge, _recorded, dir) = started_as("bridge-mate-deaf", &body, 5).await;
            let (mate, mate_dir) = mate_engine("bridge-mate-deaf-engine").await;
            bridge
                .start_analysis_impl("startpos".to_string())
                .await
                .expect("始まる");

            let refused = bridge
                .start_mate_search_impl(&mate, &StartInput::default(), "startpos".into(), None)
                .await;

            assert!(
                matches!(refused, Err(MateStartFailure::AnalysisUnresponsive)),
                "{refused:?}"
            );
            assert!(
                !mate_dir.join("seen.log").exists(),
                "詰将棋エンジンを起こしている"
            );
            bridge.shutdown_engine_impl(6).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
            let _ = std::fs::remove_dir_all(&mate_dir);
        }

        /// AC-M7: 検討を始めると、先に詰み探索を中止する（同時に走らない）
        #[tokio::test]
        async fn starting_the_analysis_ends_the_mate_search_first() {
            let (bridge, recorded, dir) = started("bridge-mate-back", ":", ":", 5).await;
            let (mate, mate_dir) = mate_engine("bridge-mate-back-engine").await;
            bridge
                .start_mate_search_impl(&mate, &StartInput::default(), "startpos".into(), None)
                .await
                .expect("詰み探索が始まる");
            assert!(mate_finished(&recorded).is_empty());

            bridge
                .start_analysis_impl("startpos".to_string())
                .await
                .expect("始まる");

            assert_eq!(mate_finished(&recorded), [MateConclusion::Cancelled]);
            wait_until("検討の go が届く", || {
                seen(&dir).contains("go infinite")
            })
            .await;
            bridge.shutdown_engine_impl(6).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
            let _ = std::fs::remove_dir_all(&mate_dir);
        }

        /// 検討の `go` は、詰み探索が終わりを流した後にしか出ない
        #[tokio::test]
        async fn the_analysis_go_comes_after_the_end_of_the_mate_search() {
            /// 終わりを流した時点で、検討の `go` が届いているかを残す
            struct AtEnd {
                dir: std::path::PathBuf,
                go_seen: std::sync::Mutex<Option<bool>>,
            }
            impl AnalysisEventSink for AtEnd {
                fn emit(&self, event: AnalysisEvent) {
                    if matches!(event, AnalysisEvent::MateFinished(_)) {
                        *self.go_seen.lock().expect("記録") =
                            Some(seen(&self.dir).contains("go infinite"));
                    }
                }
            }
            let (bridge, _recorded, dir) = started("bridge-mate-order", ":", ":", 5).await;
            let at_end = Arc::new(AtEnd {
                dir: dir.clone(),
                go_seen: std::sync::Mutex::new(None),
            });
            bridge.set_events(Arc::clone(&at_end) as _).await;
            let (mate, mate_dir) = mate_engine("bridge-mate-order-engine").await;
            bridge
                .start_mate_search_impl(&mate, &StartInput::default(), "startpos".into(), None)
                .await
                .expect("始まる");

            bridge
                .start_analysis_impl("startpos".to_string())
                .await
                .expect("始まる");

            assert_eq!(*at_end.go_seen.lock().expect("記録"), Some(false));
            bridge.shutdown_engine_impl(6).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
            let _ = std::fs::remove_dir_all(&mate_dir);
        }

        /// 順番を待っている詰み探索への中止は消えない。検討の停止が順番を持っている間に
        /// 「始める」「中止」と並べば、最後は走っていない
        #[tokio::test]
        async fn a_stop_is_not_lost_while_the_mate_search_waits_for_its_turn() {
            let body = script_with(":", ":", "sleep 1; echo 'bestmove 7g7f'", "exit 0");
            let (bridge, recorded, dir) = started_as("bridge-mate-queued", &body, 5).await;
            let bridge = Arc::new(bridge);
            let (mate, mate_dir) = mate_engine("bridge-mate-queued-engine").await;
            bridge
                .start_analysis_impl("startpos".to_string())
                .await
                .expect("始まる");
            let stopping = tokio::spawn({
                let bridge = Arc::clone(&bridge);
                async move { bridge.stop_analysis_impl(None, None).await }
            });
            wait_until("検討の stop が届く", || seen(&dir).contains("stop")).await;
            let starting = tokio::spawn({
                let (bridge, mate) = (Arc::clone(&bridge), mate.clone());
                async move {
                    bridge
                        .start_mate_search_impl(
                            &mate,
                            &StartInput::default(),
                            "startpos".into(),
                            None,
                        )
                        .await
                }
            });
            // 始める側が順番に並ぶまで待つ
            tokio::time::sleep(QUIET).await;

            bridge.stop_mate_search_impl().await;

            stopping.await.expect("task").expect("止まる");
            match starting.await.expect("task") {
                Err(MateStartFailure::Superseded) => {}
                Ok(_) => {
                    wait_until("中止で終わる", || {
                        mate_finished(&recorded) == [MateConclusion::Cancelled]
                    })
                    .await
                }
                other => panic!("{other:?}"),
            }
            bridge.shutdown_engine_impl(6).await.expect("落とせる");
            let _ = std::fs::remove_dir_all(&dir);
            let _ = std::fs::remove_dir_all(&mate_dir);
        }
    }
}
