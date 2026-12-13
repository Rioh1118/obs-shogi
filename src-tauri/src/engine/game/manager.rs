//! 走っている対局セッションの一覧。
//!
//! 対局は同時に複数走りうる（検討しながら指す、エンジン同士を2組回す）。
//! ID で引ける形にしてあるのはそのため。

use std::collections::{BTreeSet, HashMap};
use std::sync::Arc;

use tokio::sync::{Mutex, RwLock};

use crate::engine::pool::EnginePool;

use super::events::GameEventSink;
use super::session::GameSession;
use super::types::{GameId, GameSettings, GameSnapshot, Side};

const LOGT: &str = "obs_shogi::engine::game::manager";

/// 開いている対局の一覧。**アプリに1つ**（`AppState` が持つ）。
///
/// 対局の規則をここには置かない。`Phase` の判定も時計も `GameSession` の中で、
/// ここが持つのは **`GameId` から引けること**と、閉じる最中の区間を埋めることだけ。
///
/// **断り方は3つ**（知らない／いま閉じている最中／他の操作が掴んでいる）。
/// 呼び直す意味があるのは3つ目だけで、文言は `Rejection` の `Display` が持つ。
pub struct GameManager {
    sessions: RwLock<HashMap<GameId, Arc<GameSession>>>,
    /// いま閉じている最中の対局。
    ///
    /// **`GameManager` から外れている区間を埋める。** 無いと、その区間の `close_game` が
    /// 「知らない対局」として返り、呼び出し側は「何も起きていない」と読む。
    closing: Mutex<BTreeSet<GameId>>,
    /// 対局のエンジンを借りる／待機させるプール。起こす／落とすのはその中のレジストリ。
    ///
    /// **持つ。** 渡してもらう形にすると、`engine_ids` が「起こしたときのレジストリの
    /// 中でだけ意味を持つ値」なのに、そのレジストリとの対応が呼び出し側の記憶だけに
    /// なる。別のレジストリを渡すと対局は消え、`shutdown` は知らない ID として
    /// `debug` を1行出して**成功で返り**、プロセスは誰からも参照されずに残る。
    /// `Result` も `warn` も出ないので、アクティビティモニタ以外に手掛かりが無い。
    pool: Arc<EnginePool>,
}

/// 対局の操作を断る理由。
///
/// **文言を1箇所に集める。** `commands/game.rs` は「断り方の分類は
/// `GameManager::close`」と1箇所を指し、`entities/game-session` の
/// `closeGame` は3つの文言を**そのまま契約として写して**「`busy` なら
/// 呼び直すこと」と書いている。手で書くと、直し漏れた経路だけが分類から
/// 外れ、呼び出し側は呼び直さずにプロセスを残す。
///
/// 網羅の `match` を通すので、理由を1つ増やせば `Display` で数え直させられる
/// （`protocol/machine.rs` の `closed_error` と `Stall::detail` が同じ形）。
///
/// **線の向こうまでは型で割っていない。** フロントへ渡るのは `Display` の文字列だけで、
/// 呼び出し側（`closeGame`）はそれを文言で分類する。ここが持てるのは
/// Rust 側で綴りを1本にするところまで。
enum Rejection<'a> {
    /// `GameManager` に無い。何も起きていない
    Unknown(&'a GameId),
    /// 別の呼び出しがいま閉じている最中。待つこと
    Closing(&'a GameId),
    /// 他の操作が掴んでいる。エンジンは生きたまま `GameManager` に残るので、呼び直せる
    Busy(&'a GameId),
}

impl std::fmt::Display for Rejection<'_> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Rejection::Unknown(id) => write!(f, "unknown game: {id}"),
            Rejection::Closing(id) => write!(f, "the game is being closed: {id}"),
            Rejection::Busy(id) => write!(f, "the game is busy and could not be closed: {id}"),
        }
    }
}

impl Rejection<'_> {
    fn err<T>(self) -> Result<T, String> {
        Err(self.to_string())
    }
}

impl GameManager {
    /// 空の `GameManager`。`pool` は対局が使うエンジンを借りる／待機させる先。
    ///
    /// **解析と同じレジストリを持つプールを渡すこと。** 別のものを渡すと `engine_ids` の
    /// 対応先が消え、落とせないプロセスが残る（`pool` 欄の doc）。
    pub fn new(pool: Arc<EnginePool>) -> Self {
        Self {
            sessions: RwLock::default(),
            closing: Mutex::default(),
            pool,
        }
    }

    /// 対局を始め、`GameManager` に載せて `GameId` を返す。
    ///
    /// **`events` の購読は呼ぶ前に張ること。** 最初の `TurnChanged` と最初の `go` は
    /// これが返る**前に**走る。`GameId` はまだ手に入らないので、購読側は
    /// **全部の対局を受けてから選り分ける**形になる（→ `GameSession::start`）。
    ///
    /// 返るまで最大 `START_TIMEOUT`。取り消す経路は無い。
    ///
    /// # エラー
    ///
    /// 設定が通らなかったか、エンジンを起こせなかった。
    /// **時間切れ側は `TIMED_OUT` の綴りで始まる**（→ `failure-surfacing.md` の F-27）。
    /// `GameManager` には何も載らず、起こした側のプロセスは落としてある。
    pub async fn start(
        &self,
        events: Arc<dyn GameEventSink>,
        settings: GameSettings,
    ) -> Result<GameId, String> {
        let session = GameSession::start(&self.pool, events, settings).await?;
        let id = session.id.clone();
        self.sessions
            .write()
            .await
            .insert(id.clone(), Arc::new(session));
        log::info!(target: LOGT, "start: ok game_id={}", id);
        Ok(id)
    }

    /// 対局を閉じ、使っていたエンジンを落とす。
    ///
    /// **終局しただけでは落ちない。** 呼ばないとプロセスが残る
    /// （→ `docs/state-transitions/game-session.md` の不変条件5
    /// 「`close_game` を呼ぶまでエンジンプロセスは落ちない」）。
    ///
    /// # エラー
    ///
    /// **断り方は3つ**（知らない対局／いま閉じている最中／他の操作が掴んでいる）。
    /// **呼び直す意味があるのは3つ目だけ。** 文言はこのファイルの `Rejection` が
    /// 1箇所で持つので、ここでは呼び直しの要否だけを言う。
    ///
    /// `Busy` は他の操作が同じ対局を掴んでいる。**中断は試みたが、通ったかは
    /// 保証しない**（`CLOSE_ABORT_TIMEOUT` を超えると warn を1行残して先へ進む
    /// ＝探索も時計も続いている）。**エンジンは生きたまま `GameManager` に残る**ので
    /// そのまま呼び直せる。呼び直さないとプロセスが残る。
    pub async fn close(&self, game_id: &GameId) -> Result<(), String> {
        // **「知らない」と「いま閉じている」を分ける。** `close` は `GameManager` から
        // 外してから最大十数秒待つので、その間に2本目が入ると `unknown game` を
        // 受け取る。受けた側が「何も起きていない」と読むと、直後に `GameManager` へ戻る
        // セッション（エンジンは生きている）を誰も閉じないまま置き去りにする。
        {
            let mut closing = self.closing.lock().await;
            if closing.contains(game_id) {
                return Rejection::Closing(game_id).err();
            }
            if !self.sessions.read().await.contains_key(game_id) {
                return Rejection::Unknown(game_id).err();
            }
            closing.insert(game_id.clone());
        }

        let guard = ClosingGuard {
            closing: &self.closing,
            game_id: game_id.clone(),
        };
        let result = self.take_and_close(game_id).await;
        drop(guard);
        // `Drop` が `try_lock` に失敗していても、ここで確実に外す
        self.closing.lock().await.remove(game_id);
        result
    }

    async fn take_and_close(&self, game_id: &GameId) -> Result<(), String> {
        let session = self.sessions.write().await.remove(game_id);
        let Some(session) = session else {
            return Rejection::Unknown(game_id).err();
        };

        // `close` はセッションを消費するので、他に持たれていたら落とせない。
        match Arc::try_unwrap(session) {
            Ok(session) => session.close(&self.pool).await,
            Err(session) => {
                // 誰かが操作中。中断だけ通して、**`GameManager` へ戻す。**
                //
                // 戻さないと、この `Arc` を最後に手放した者がセッションごと
                // drop してエンジンの ID が消え、プロセスを落とす手掛かりが
                // どこにも残らない。`close_all` も `GameManager` しか見ないので拾えない。
                // 戻しておけば、次の `close_game` か `close_all` で落とせる。
                //
                // 中断の上限と失敗の分類は `GameSession` が1箇所で持つ
                //
                // **ここでログを書かない。** 案内（`closeGame` の doc）は間隔を
                // 空けろと書いているが、守らせる手立ては無い——待たずに呼び直す
                // 実装ではこの分岐がミリ秒で回る。絞りを通らない行を1本でも置くと、`log_rejection`
                // が守っているログの予算（`LOG_FILE_BUDGET` ＋ `KeepOne`）を
                // その1本だけで一周させられる。伝えたいこと（`GameManager` へ戻した）は
                // `Rejection::Busy` の doc と、絞りを通る `commands::game` の
                // 1行が持つ
                session.abort_within_budget().await;
                self.sessions.write().await.insert(game_id.clone(), session);
                return Rejection::Busy(game_id).err();
            }
        }
        Ok(())
    }

    /// `GameManager` の全部を閉じる。**閉じられなかったものは残り、1行残す。**
    ///
    /// `close` は操作中の対局を閉じられずに `GameManager` へ戻すので、ここで潰すと
    /// 「一括で閉じたのにエンジンが残っている」が痕跡なしに起きる。
    /// 戻る `Vec` は閉じられなかった対局の ID
    pub async fn close_all(&self) -> Vec<GameId> {
        let ids: Vec<GameId> = self.sessions.read().await.keys().cloned().collect();
        let mut left = Vec::new();
        for id in ids {
            if let Err(e) = self.close(&id).await {
                log::warn!(target: LOGT, "close_all: could not close {id}: {e}");
                left.push(id);
            }
        }
        left
    }

    /// 人間の着手を1手預ける。**状態と手番が合っているときだけ通る。**
    ///
    /// # エラー
    ///
    /// 断り方は `GameSession::submit_move` が決める（知らない対局／状態が違う／
    /// 手番が違う／その側がエンジン／書式が壊れている／終局済み／裁定待ち）。
    /// **`Err` の文言でしか区別できない**（→ `failure-surfacing.md` の F-28）。
    pub async fn submit_move(
        &self,
        game_id: &GameId,
        side: Side,
        usi_move: String,
    ) -> Result<(), String> {
        self.get(game_id).await?.submit_move(side, usi_move).await
    }

    /// 裁定「続く」を返し、次の手番へ進める。`moves` は**フロントが持つ指し手列**。
    ///
    /// **`AwaitingRuling` でだけ通る。** Rust は将棋の規則で終局を判定しないので、
    /// これか `end_by_rule` のどちらかが来るまで対局は進まない
    /// （来ないと `RULING_TIMEOUT` で `RulingTimeout` として終局する）。
    ///
    /// # エラー
    ///
    /// 状態が違う／`moves` がいまの写しの続きになっていない／終局済み。
    pub async fn continue_game(&self, game_id: &GameId, moves: Vec<String>) -> Result<(), String> {
        self.get(game_id).await?.continue_game(moves).await
    }

    /// 裁定「終局」を返す。**詰み・千日手・持将棋を判定したのは呼び出し側。**
    ///
    /// `detail` は長すぎても断らない——切り詰める。断ると `RULING_TIMEOUT` が
    /// 別の結末で終局させてしまい、勝敗が消える。
    pub async fn end_by_rule(
        &self,
        game_id: &GameId,
        winner: Option<Side>,
        detail: Option<String>,
    ) -> Result<(), String> {
        self.get(game_id).await?.end_by_rule(winner, detail).await
    }

    /// `side` の投了で終局させる。**エンジンの投了はここを通らない**
    /// （`bestmove resign` は探索の結果として届く）。
    pub async fn resign(&self, game_id: &GameId, side: Side) -> Result<(), String> {
        self.get(game_id).await?.resign(side).await
    }

    /// 利用者の中断で終局させる。**エンジンプロセスは落ちない**——落とすのは `close`。
    ///
    /// 結末は `Aborted`。アプリが裁定を返せずに迎えた終局は `RulingTimeout` で、
    /// ここを通らない。
    pub async fn abort(&self, game_id: &GameId) -> Result<(), String> {
        self.get(game_id).await?.abort().await
    }

    /// いまの状態・手番・時計をまとめて読む。**イベントを取りこぼした後の突き合わせ用。**
    ///
    /// 時計は読んだ時点で組み直すので、`RunningClock` の「尽きる時刻」は
    /// 呼ぶたびに変わる。
    pub async fn snapshot(&self, game_id: &GameId) -> Result<GameSnapshot, String> {
        self.get(game_id).await?.snapshot().await
    }

    /// 開いている対局の ID。**閉じている最中のものも含める。**
    ///
    /// 含めないと、`close` が `GameManager` から外している数秒のあいだ、
    /// 「閉じ忘れを拾う」ためのこの関数から、まさに閉じ損ねようとしている対局が消える。
    pub async fn ids(&self) -> Vec<GameId> {
        let mut ids: BTreeSet<GameId> = self.sessions.read().await.keys().cloned().collect();
        ids.extend(self.closing.lock().await.iter().cloned());
        ids.into_iter().collect()
    }

    /// **「知らない」と「いま閉じている」を分ける。**
    ///
    /// `close` は `GameManager` から外してから最大十数秒待つ。その間に `unknown game` を返すと、
    /// 生きている対局への `get_game_state`（取りこぼし後の突き合わせ）や
    /// `submit_game_move` が「無い対局」として断られる。
    async fn get(&self, game_id: &GameId) -> Result<Arc<GameSession>, String> {
        if let Some(session) = self.sessions.read().await.get(game_id).cloned() {
            return Ok(session);
        }
        if self.closing.lock().await.contains(game_id) {
            return Rejection::Closing(game_id).err();
        }
        Rejection::Unknown(game_id).err()
    }
}

/// `closing` から必ず外すためのガード。
///
/// **戻り値に頼らない。** `insert` と `remove` の間で future が drop されるか
/// panic すると ID が残り続け、以後その対局は `the game is being closed` を
/// 返し続ける——`close_all` も `close` を通るので拾えず、落とす経路が
/// 終了時の `shutdown_all` だけになる。**その経路は既にある**——`lib.rs` の
/// 終了フックが `close_all` を `CLOSE_TIMEOUT` で包んでいて、`close_all` は
/// `close` を順に呼ぶので、締切が切れた瞬間にどれかの future が途中で落ちる。
struct ClosingGuard<'a> {
    closing: &'a Mutex<BTreeSet<GameId>>,
    game_id: GameId,
}

impl Drop for ClosingGuard<'_> {
    fn drop(&mut self) {
        // `Drop` は async になれないので `try_lock` しかできない。
        //
        // **失敗したら黙って諦めない。** 外せなかった ID を消す経路はどこにも無く、
        // その対局は以後ずっと `the game is being closed` を返し続ける——
        // `close_all` も `close` を通るので拾えず、落とす経路が終了時の掃除だけになる。
        // せめて追える形で残す
        if let Ok(mut closing) = self.closing.try_lock() {
            closing.remove(&self.game_id);
            return;
        }
        log::error!(
            target: LOGT,
            "close: could not clear the closing mark game_id={}; \
             the game will keep reporting `being closed`",
            self.game_id
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::game::events::DiscardEvents;
    use crate::engine::game::types::{PlayerSpec, TimeLimit};
    use crate::engine::registry::EngineRegistry;

    fn two_humans() -> GameSettings {
        let limit = TimeLimit {
            main_ms: 60_000,
            byoyomi_ms: 0,
            increment_ms: 0,
        };
        GameSettings {
            black: PlayerSpec::Human {
                name: "先手".to_string(),
            },
            white: PlayerSpec::Human {
                name: "後手".to_string(),
            },
            black_time: limit,
            white_time: limit,
            start_sfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1"
                .to_string(),
            initial_moves: Vec::new(),
            enforce_engine_timeout: false,
        }
    }

    /// 閉じている最中の対局を「知らない対局」と言わないこと。
    ///
    /// **`close` は `GameManager` から外してから待つ。** その間に `unknown game` を返すと、
    /// 生きている対局への `get_game_state`（取りこぼし後の突き合わせ）が
    /// 「無い対局」として断られ、`list_games`（閉じ忘れを拾うコマンド）からも消える。
    #[tokio::test]
    async fn a_game_being_closed_is_not_reported_as_unknown() {
        let games = GameManager::new(Arc::new(EnginePool::new(Arc::new(EngineRegistry::new()))));
        let id = games
            .start(Arc::new(DiscardEvents), two_humans())
            .await
            .expect("人間だけの対局は起動できるはず");

        // `GameManager` から外した状態を作る（`take_and_close` の中の区間）
        let session = games
            .sessions
            .write()
            .await
            .remove(&id)
            .expect("GameManager にある");
        games.closing.lock().await.insert(id.clone());

        let error = games
            .snapshot(&id)
            .await
            .expect_err("閉じている最中に状態を返している");
        assert!(
            error.contains("being closed"),
            "「知らない対局」と言っている: {error}"
        );
        assert!(
            games.ids().await.contains(&id),
            "閉じ忘れを拾うコマンドから、閉じ損ねている対局が消えている"
        );

        // **`close` 側の事前チェックも見る。** `snapshot` だけだと、2本目の
        // `close_game` が「知らない対局」を受け取る経路が固定されない——
        // そのとき doc の契約に従うと、閉じ損ねている対局を誰も呼び直さない
        let error = games
            .close(&id)
            .await
            .expect_err("閉じている最中にもう一度閉じられている");
        assert!(
            error.contains("being closed"),
            "「知らない対局」と言っている: {error}"
        );

        // 後始末
        games.closing.lock().await.remove(&id);
        games.sessions.write().await.insert(id, session);
    }

    /// 掴まれている対局は閉じられず、**`GameManager` に残ること**。
    ///
    /// 戻さないと、この `Arc` を最後に手放した者がセッションごと drop して
    /// `engine_ids` が消え、**プロセスを落とす手掛かりがどこにも残らない**。
    /// `close_all` も `GameManager` しか見ないので拾えない。
    #[tokio::test]
    async fn a_borrowed_game_is_refused_and_kept_in_the_ledger() {
        let games = GameManager::new(Arc::new(EnginePool::new(Arc::new(EngineRegistry::new()))));
        let id = games
            .start(Arc::new(DiscardEvents), two_humans())
            .await
            .expect("人間だけの対局は起動できるはず");

        // 誰かが掴んでいる状態を作る
        let held = games
            .sessions
            .read()
            .await
            .get(&id)
            .cloned()
            .expect("GameManager にある");

        let error = games
            .close(&id)
            .await
            .expect_err("掴まれている対局を閉じている");
        assert!(error.contains("busy"), "断る理由が変わっている: {error}");
        assert!(
            games.sessions.read().await.contains_key(&id),
            "閉じられなかった対局を GameManager から落としている"
        );
        assert_eq!(
            games.close_all().await,
            vec![id.clone()],
            "閉じられなかった対局が `close_all` の戻りに出ていない"
        );

        drop(held);
        games.close(&id).await.expect("手放した後も閉じられない");
    }

    /// 閉じているフラグが、ガードを落とせば必ず外れること。
    ///
    /// 外れないと、その対局は以後ずっと `the game is being closed` を返し続ける
    /// ——`close_all` も `close` を通るので拾えず、落とす経路が終了時の掃除だけになる。
    #[tokio::test]
    async fn dropping_the_guard_clears_the_closing_mark() {
        let games = GameManager::new(Arc::new(EnginePool::new(Arc::new(EngineRegistry::new()))));
        let id = GameId::new("g".to_string());
        games.closing.lock().await.insert(id.clone());

        {
            let _guard = ClosingGuard {
                closing: &games.closing,
                game_id: id.clone(),
            };
        }

        assert!(
            !games.closing.lock().await.contains(&id),
            "ガードを drop しても `closing` に残っている"
        );
    }
}
