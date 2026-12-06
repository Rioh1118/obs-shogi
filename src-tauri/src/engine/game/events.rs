//! 対局の出来事をどこへ流すか。
//!
//! **`Runner` を `tauri::AppHandle` に依存させない。** 具象に依存すると、
//! 対局の状態機械を回すのに Tauri のランタイムが要る。宛先を差し替えられないと
//! `emit` は黙って捨てるだけになり、`Over` を出したか、`TurnChanged` に何を
//! 載せたかを**テストする手段が無い**——`game-session.md` の `G2` 行のセルは、
//! そこを観測できないと埋められない。
//!
//! 向きは、上（`commands`）が下（`game`）の決めたトレイトに合わせる。

use super::types::GameEvent;

/// 対局の出来事の宛先。
///
/// **`game` が持つトレイトで、`tauri` を知らない。** 実装（`TauriEvents`）は
/// 上のレイヤ（`commands::game`）に置く——下が上を知らない、を保つため。
pub trait GameEventSink: Send + Sync + 'static {
    /// 1件流す。**失敗しても対局を止めない。**
    ///
    /// 届かないことは対局の進行と関係が無い（フロントが落ちていても
    /// エンジンは指し続ける）。失敗の扱いは実装側が決める。
    fn emit(&self, event: GameEvent);
}

/// どこへも流さない宛先。テストの既定。
///
/// `Option<Sink>` にしないのは、`None` の分岐が
/// 呼び出し側に出るのを避けるため（出ると「宛先が無いこともある」を
/// 進行のコードが知ることになる）。
#[cfg(test)]
pub struct DiscardEvents;

#[cfg(test)]
impl GameEventSink for DiscardEvents {
    fn emit(&self, _event: GameEvent) {}
}

/// 流れた出来事を溜める宛先。
///
/// これが無いと、対局が何を出したかをテストできない。
///
/// **`cfg(test)` で切る。** 使うのはユニットテストだけで、`engine` は crate の外へ
/// 出ないので `src-tauri/tests/` の結合テストからも届かない（`lib.rs` の `pub(crate) mod engine`）。
#[cfg(test)]
#[derive(Default)]
pub struct RecordedEvents {
    events: std::sync::Mutex<Vec<GameEvent>>,
}

#[cfg(test)]
impl RecordedEvents {
    pub fn take(&self) -> Vec<GameEvent> {
        std::mem::take(&mut self.events.lock().expect("宛先の記録が毒されている"))
    }
}

#[cfg(test)]
impl GameEventSink for RecordedEvents {
    fn emit(&self, event: GameEvent) {
        self.events
            .lock()
            .expect("宛先の記録が毒されている")
            .push(event);
    }
}
