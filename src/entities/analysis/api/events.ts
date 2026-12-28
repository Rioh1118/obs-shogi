import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import {
  EVT_ANALYSIS_COMPLETE,
  EVT_ANALYSIS_UPDATE,
  type AnalysisResult,
  type AnalysisUpdate,
} from "@/shared/api/wire.gen";
import { subscribeAll } from "@/shared/api/event/subscribeAll";
import type { AnalysisSessionId } from "@/entities/analysis/api/tauri";

type AnalysisEventListener = (sessionId: AnalysisSessionId, result: AnalysisResult) => void;

function listenToAnalysisEvent(
  eventName: string,
  callback: AnalysisEventListener,
): Promise<UnlistenFn> {
  return listen<AnalysisUpdate & { sessionId: AnalysisSessionId }>(eventName, (event) => {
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
    () => listenToAnalysisEvent(EVT_ANALYSIS_UPDATE, listeners.onUpdate),
    () => listenToAnalysisEvent(EVT_ANALYSIS_COMPLETE, listeners.onComplete),
  ]);
}
