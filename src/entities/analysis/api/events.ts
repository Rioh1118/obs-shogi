import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { AnalysisResult } from "@/entities/engine";
import { subscribeAll } from "@/shared/api/event/subscribeAll";
import { ANALYSIS_EVENT_NAMES } from "@/entities/analysis/api/eventNames";
import type { AnalysisSessionId } from "@/entities/analysis/api/tauri";

type AnalysisEvent = { sessionId: AnalysisSessionId; result: AnalysisResult };

type AnalysisEventListener = (sessionId: AnalysisSessionId, result: AnalysisResult) => void;

function listenToAnalysisEvent(
  eventName: string,
  callback: AnalysisEventListener,
): Promise<UnlistenFn> {
  return listen<AnalysisEvent>(eventName, (event) => {
    callback(event.payload.sessionId, event.payload.result);
  });
}

type AnalysisEventListeners = {
  onUpdate: AnalysisEventListener;
  onComplete: AnalysisEventListener;
};

/**
 * 検討の途中経過（`onUpdate`）と、探索の完了（`onComplete`）のイベントのリッスンを開始して、両方を
 * 解除する関数を返す。
 *
 * 解放したセッションのイベントも届くので、呼び出し側が `sessionId` を照合する。`stop` に対する
 * `bestmove` では `onComplete` を呼び出さない。
 */
export async function setupAnalysisEventListeners(
  listeners: AnalysisEventListeners,
): Promise<() => void> {
  return subscribeAll([
    () => listenToAnalysisEvent(ANALYSIS_EVENT_NAMES.UPDATE, listeners.onUpdate),
    () => listenToAnalysisEvent(ANALYSIS_EVENT_NAMES.COMPLETE, listeners.onComplete),
  ]);
}
