import { listen } from "@tauri-apps/api/event";
import { subscribeAll } from "@/shared/api/event/subscribeAll";
import {
  EVT_ENGINE_ANSWERED,
  EVT_ENGINE_EXITED,
  EVT_ENGINE_UNRESPONSIVE,
  type EngineAnswered,
  type EngineExited,
  type EngineUnresponsive,
  type UnresponsiveReason,
} from "@/shared/api/wire.gen";

/**
 * エンジンのプロセスのイベントのハンドラ。`request` は、プロセスを起動したリクエストの番号である。
 * 以前に起動したプロセスのイベントも届くので、最後のリクエストの番号と比較して、異なるイベントは
 * 無視する。`lastOutput` は、エンジンが最後に出力した行である
 */
export type EngineEventListeners = {
  onExited: (request: number, lastOutput: string | null) => void;
  onUnresponsive: (request: number, reason: UnresponsiveReason, lastOutput: string | null) => void;
  onAnswered: (request: number) => void;
};

/**
 * エンジンのプロセスのイベントをリッスンして、解除する関数を返す。1つでもリッスンに失敗した場合は、
 * 登録したリスナーを解除して reject する
 */
export async function setupEngineEventListeners(
  listeners: EngineEventListeners,
): Promise<() => void> {
  return subscribeAll([
    () =>
      listen<EngineExited>(EVT_ENGINE_EXITED, (event) => {
        listeners.onExited(event.payload.request, event.payload.lastOutput);
      }),
    () =>
      listen<EngineUnresponsive>(EVT_ENGINE_UNRESPONSIVE, (event) => {
        const { request, reason, lastOutput } = event.payload;
        listeners.onUnresponsive(request, reason, lastOutput);
      }),
    () =>
      listen<EngineAnswered>(EVT_ENGINE_ANSWERED, (event) => {
        listeners.onAnswered(event.payload.request);
      }),
  ]);
}
