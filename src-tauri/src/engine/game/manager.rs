//! 開いている対局の一覧。対局を閉じる処理と、同じ対局の他の操作の競合を隠蔽する。

use std::collections::{BTreeSet, HashMap};
use std::sync::Arc;

use tokio::sync::{Mutex, RwLock};

use crate::engine::pool::EnginePool;

use super::events::GameEventSink;
use super::session::GameSession;
use super::types::{GameId, GameSettings, GameSnapshot, Side};

const LOGT: &str = "obs_shogi::engine::game::manager";

/// 開いている対局の一覧と、対局の操作。
///
/// 対局の識別子を受け取るメソッドは、対局がない場合と、対局を閉じる処理の途中の場合に、別の説明のエラーを返す。
pub struct GameManager {
    sessions: RwLock<HashMap<GameId, Arc<GameSession>>>,
    closing: Mutex<BTreeSet<GameId>>,
    pool: Arc<EnginePool>,
}

enum Rejection<'a> {
    Unknown(&'a GameId),
    Closing(&'a GameId),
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
    /// `pool` は、対局のエンジンを借りて、対局を閉じた後に待機させるプールである。
    pub fn new(pool: Arc<EnginePool>) -> Self {
        Self {
            sessions: RwLock::default(),
            closing: Mutex::default(),
            pool,
        }
    }

    /// 対局を開始して、識別子を返す。エンジンの起動と `usinewgame` までを待つ。待ち時間の上限は `START_TIMEOUT` で、
    /// 取り消す方法はない。
    ///
    /// 最初の `GameEvent::TurnChanged` は、返る前に `events` に送る。最初の探索の失敗は、`GameEvent::Over` で送る。
    ///
    /// # エラー
    ///
    /// 設定の検査の失敗と、エンジンの起動の失敗を返す。時間切れの説明は `TIMED_OUT` で開始する。エンジンのプロセスは
    /// 残らない。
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

    /// 対局を閉じる。終局していない場合は、中断する。全部の探索の停止を確認できた場合は、エンジンのプロセスを待機させて、
    /// 確認できない場合は終了させる。
    ///
    /// 終局した対局も、このメソッドを呼び出すまで、エンジンのプロセスが残る。
    ///
    /// # エラー
    ///
    /// 次のどれかの文字列で開始する説明を返す。
    ///
    /// - `unknown game`: 対局がない
    /// - `the game is being closed`: 別の呼び出しが閉じている
    /// - `the game is busy and could not be closed`: 他の操作の実行中である。対局の中断だけを試みて、対局とエンジンの
    ///   プロセスは残る。もう一度呼び出すと、閉じられる場合がある
    pub async fn close(&self, game_id: &GameId) -> Result<(), String> {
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
        self.closing.lock().await.remove(game_id);
        result
    }

    async fn take_and_close(&self, game_id: &GameId) -> Result<(), String> {
        let session = self.sessions.write().await.remove(game_id);
        let Some(session) = session else {
            return Rejection::Unknown(game_id).err();
        };

        match Arc::try_unwrap(session) {
            Ok(session) => session.close(&self.pool).await,
            Err(session) => {
                session.abort_within_budget().await;
                self.sessions.write().await.insert(game_id.clone(), session);
                return Rejection::Busy(game_id).err();
            }
        }
        Ok(())
    }

    /// 全部の対局を、1つずつ閉じる。閉じられなかった対局の識別子を返す。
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

    /// 人の対局者の指し手を決定する。合法手であるかどうかは検査しない。
    ///
    /// `Ok` の場合は、`GameEvent::MoveDecided` を発行済みで、対局は `continue_game` か `end_by_rule` を待つ。
    ///
    /// # エラー
    ///
    /// 手番ではない場合、エンジンの対局者の場合、指し手の形式が正しくない場合、裁定を待っている場合、終局した場合、
    /// 時間切れになった場合に返す。
    pub async fn submit_move(
        &self,
        game_id: &GameId,
        side: Side,
        usi_move: String,
    ) -> Result<(), String> {
        self.get(game_id).await?.submit_move(side, usi_move).await
    }

    /// 対局を続行する裁定を返して、次の手番を開始する。`moves` は、棋譜の開始局面からの全部の指し手で、最後は
    /// `GameEvent::MoveDecided` の指し手である。
    ///
    /// 指し手の数が `MAX_PLIES` を超えた場合は、終局にして `Ok` を返す。
    ///
    /// # エラー
    ///
    /// 裁定を待っていない場合と、`moves` が前の列に決定した指し手を1つ追加した列ではない場合に返す。対局の状態は
    /// 変更しない。
    pub async fn continue_game(&self, game_id: &GameId, moves: Vec<String>) -> Result<(), String> {
        self.get(game_id).await?.continue_game(moves).await
    }

    /// `GameOverReason::Rule` で終局にする。`winner` の `None` は引き分けである。長い `detail` は、拒否しないで
    /// 切り詰める。終局した対局では、エラーを返す。
    pub async fn end_by_rule(
        &self,
        game_id: &GameId,
        winner: Option<Side>,
        detail: Option<String>,
    ) -> Result<(), String> {
        self.get(game_id).await?.end_by_rule(winner, detail).await
    }

    /// 人の対局者の投了で終局にする。エンジンの対局者の場合と、終局した場合は、エラーを返す。
    pub async fn resign(&self, game_id: &GameId, side: Side) -> Result<(), String> {
        self.get(game_id).await?.resign(side).await
    }

    /// 勝敗なしで終局にする。エンジンのプロセスは、`close` まで残る。終局した対局では、エラーを返す。
    pub async fn abort(&self, game_id: &GameId) -> Result<(), String> {
        self.get(game_id).await?.abort().await
    }

    /// 現在の対局の状態を返す。終局した対局でも返す。
    pub async fn snapshot(&self, game_id: &GameId) -> Result<GameSnapshot, String> {
        self.get(game_id).await?.snapshot().await
    }

    /// 開いている対局の識別子を返す。閉じる処理の途中の対局と、終局した対局を含む。
    pub async fn ids(&self) -> Vec<GameId> {
        let mut ids: BTreeSet<GameId> = self.sessions.read().await.keys().cloned().collect();
        ids.extend(self.closing.lock().await.iter().cloned());
        ids.into_iter().collect()
    }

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

struct ClosingGuard<'a> {
    closing: &'a Mutex<BTreeSet<GameId>>,
    game_id: GameId,
}

impl Drop for ClosingGuard<'_> {
    fn drop(&mut self) {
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

    #[tokio::test]
    async fn a_game_being_closed_is_not_reported_as_unknown() {
        let games = GameManager::new(Arc::new(EnginePool::new(Arc::new(EngineRegistry::new()))));
        let id = games
            .start(Arc::new(DiscardEvents), two_humans())
            .await
            .expect("人間だけの対局は起動できるはず");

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

        let error = games
            .close(&id)
            .await
            .expect_err("閉じている最中にもう一度閉じられている");
        assert!(
            error.contains("being closed"),
            "「知らない対局」と言っている: {error}"
        );

        games.closing.lock().await.remove(&id);
        games.sessions.write().await.insert(id, session);
    }

    #[tokio::test]
    async fn a_borrowed_game_is_refused_and_kept_in_the_ledger() {
        let games = GameManager::new(Arc::new(EnginePool::new(Arc::new(EngineRegistry::new()))));
        let id = games
            .start(Arc::new(DiscardEvents), two_humans())
            .await
            .expect("人間だけの対局は起動できるはず");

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
