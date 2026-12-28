import { listen } from "@tauri-apps/api/event";
import { subscribeAll } from "@/shared/api/event/subscribeAll";
import type { UnresponsiveReason } from "@/entities/engine/api/rust-types";
import { EVENT_NAMES } from "@/entities/engine/api/eventNames";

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
      listen<{ request: number; lastOutput: string | null }>(EVENT_NAMES.ENGINE_EXITED, (event) => {
        listeners.onExited(event.payload.request, event.payload.lastOutput);
      }),
    () =>
      listen<{ request: number; reason: UnresponsiveReason; lastOutput: string | null }>(
        EVENT_NAMES.ENGINE_UNRESPONSIVE,
        (event) => {
          const { request, reason, lastOutput } = event.payload;
          listeners.onUnresponsive(request, reason, lastOutput);
        },
      ),
    () =>
      listen<{ request: number }>(EVENT_NAMES.ENGINE_ANSWERED, (event) => {
        listeners.onAnswered(event.payload.request);
      }),
  ]);
}
