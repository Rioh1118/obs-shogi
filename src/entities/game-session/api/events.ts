import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { EVT_GAME, type GameEvent } from "@/shared/api/wire.gen";

/**
 * 対局のイベントをリッスンして、解除する関数を返す。
 *
 * `moveDecided` を受け取った場合は、`continueGame` または `endGameByRule` を呼び出す。どちらも
 * 呼び出さない場合は、対局が停止して、Rust が `rulingTimeout` で終局にする。
 */
export async function listenToGameEvents(
  callback: (event: GameEvent) => void,
): Promise<UnlistenFn> {
  return await listen<GameEvent>(EVT_GAME, (event) => {
    callback(event.payload);
  });
}
