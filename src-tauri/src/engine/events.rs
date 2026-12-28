//! 検討と詰み探索のイベントと、その送信先。送信先の設定と、送信に使用する方法を、発行する側から隠蔽する。

use std::sync::{Arc, PoisonError, RwLock};

use super::wire::{
    AnalysisUpdate, EngineAnswered, EngineExited, EngineUnresponsive, MateSearchFinished,
    MateSearchUpdate,
};

/// 検討と詰み探索が発行するイベント
#[derive(Debug, Clone)]
pub enum AnalysisEvent {
    Update(AnalysisUpdate),
    /// エンジンが自分で探索を完了した。停止した探索では発行しない
    Complete(AnalysisUpdate),
    /// 検討のエンジンのプロセスが自分で終了した。アプリが終了させた場合は発行しない
    EngineExited(EngineExited),
    /// 検討のエンジンに指示が届かなくなった
    EngineUnresponsive(EngineUnresponsive),
    /// 検討のエンジンが、`stop` に遅れて `bestmove` を返した
    EngineAnswered(EngineAnswered),
    MateUpdate(MateSearchUpdate),
    MateFinished(MateSearchFinished),
    /// 使用していない詰将棋エンジンを終了させた
    MateEngineEnded,
}

/// イベントの送信先
pub trait AnalysisEventSink: Send + Sync + 'static {
    /// 1つのイベントを送る。tokio のタスクから同期で呼び出されるので、実装は待たないで返る。失敗は、呼び出し
    /// 側に返さない。
    fn emit(&self, event: AnalysisEvent);
}

/// 送信先を設定できる、イベントの発行の窓口。複製した値は、送信先を共有する
#[derive(Clone, Default)]
pub struct AnalysisEvents {
    sink: Arc<RwLock<Option<Arc<dyn AnalysisEventSink>>>>,
}

impl std::fmt::Debug for AnalysisEvents {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AnalysisEvents").finish_non_exhaustive()
    }
}

impl AnalysisEvents {
    /// 送信先を設定する。設定する前に発行したイベントは破棄する。
    pub fn send_to(&self, sink: impl AnalysisEventSink) {
        let sink: Arc<dyn AnalysisEventSink> = Arc::new(sink);
        *self.sink.write().unwrap_or_else(PoisonError::into_inner) = Some(sink);
    }

    pub fn emit(&self, event: AnalysisEvent) {
        let sink = {
            let sink = self.sink.read().unwrap_or_else(PoisonError::into_inner);
            sink.clone()
        };
        if let Some(sink) = sink {
            sink.emit(event);
        }
    }
}

#[cfg(test)]
pub mod record {
    //! 発行したイベントを、発行した順に記録する送信先。

    use std::sync::Mutex;

    use super::*;

    #[derive(Debug, Clone, Default)]
    pub struct Record(Arc<Mutex<Vec<AnalysisEvent>>>);

    impl AnalysisEventSink for Record {
        fn emit(&self, event: AnalysisEvent) {
            self.0.lock().expect("記録").push(event);
        }
    }

    impl Record {
        /// `pick` が `Some` を返したイベントの値を、発行した順に返す。
        pub fn all<T>(&self, pick: impl Fn(&AnalysisEvent) -> Option<T>) -> Vec<T> {
            self.0
                .lock()
                .expect("記録")
                .iter()
                .filter_map(pick)
                .collect()
        }

        pub fn exits(&self) -> Vec<EngineExited> {
            self.all(|event| match event {
                AnalysisEvent::EngineExited(exited) => Some(exited.clone()),
                _ => None,
            })
        }

        pub fn unresponsive(&self) -> Vec<EngineUnresponsive> {
            self.all(|event| match event {
                AnalysisEvent::EngineUnresponsive(unresponsive) => Some(unresponsive.clone()),
                _ => None,
            })
        }

        pub fn answers(&self) -> Vec<u64> {
            self.all(|event| match event {
                AnalysisEvent::EngineAnswered(answered) => Some(answered.request),
                _ => None,
            })
        }

        pub fn completes(&self) -> Vec<AnalysisUpdate> {
            self.all(|event| match event {
                AnalysisEvent::Complete(update) => Some(update.clone()),
                _ => None,
            })
        }

        pub fn updates(&self) -> usize {
            self.all(|event| matches!(event, AnalysisEvent::Update(_)).then_some(()))
                .len()
        }

        pub fn finished(&self) -> Vec<MateSearchFinished> {
            self.all(|event| match event {
                AnalysisEvent::MateFinished(finished) => Some(finished.clone()),
                _ => None,
            })
        }

        pub fn mate_updates(&self) -> Vec<MateSearchUpdate> {
            self.all(|event| match event {
                AnalysisEvent::MateUpdate(update) => Some(update.clone()),
                _ => None,
            })
        }

        pub fn mate_engine_ends(&self) -> usize {
            self.all(|event| matches!(event, AnalysisEvent::MateEngineEnded).then_some(()))
                .len()
        }
    }

    #[test]
    fn an_event_goes_to_the_sink_that_was_set_last() {
        let events = AnalysisEvents::default();
        events.emit(AnalysisEvent::MateEngineEnded);
        let (first, second) = (Record::default(), Record::default());
        let shared = events.clone();
        for record in [&first, &second] {
            shared.send_to(record.clone());
            events.emit(AnalysisEvent::MateEngineEnded);
        }
        assert_eq!(
            (first.mate_engine_ends(), second.mate_engine_ends()),
            (1, 1)
        );
    }
}
