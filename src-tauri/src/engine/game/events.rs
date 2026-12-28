//! 対局のイベントを受信する値のトレイト。イベントの送信に `tauri` を使用することを、`game` の他の
//! モジュールから隠蔽する。

use super::types::GameEvent;

/// 対局のイベントを受信する値
pub trait GameEventSink: Send + Sync + 'static {
    /// 1つのイベントを受信する。対局の処理の中で、同期で呼び出されるので、実装は待たないで返る。失敗は、
    /// 呼び出し側に返さない。
    fn emit(&self, event: GameEvent);
}

#[cfg(test)]
pub struct DiscardEvents;

#[cfg(test)]
impl GameEventSink for DiscardEvents {
    fn emit(&self, _event: GameEvent) {}
}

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
