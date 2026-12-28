import { invoke } from "@tauri-apps/api/core";
import type { UpdaterState } from "@/entities/updater/model/types";
import { trackFileWrite } from "@/shared/lib/pendingWork";

/**
 * `updater.json` を読み込む。ファイルがない場合と、内容を読み取れない場合は、既定値を返す。設定の
 * フォルダを取得できない場合は失敗する。
 */
export async function loadUpdaterState(): Promise<UpdaterState> {
  return invoke<UpdaterState>("load_updater_state");
}

/** `updater.json` の全体を `state` で置き換える */
export async function saveUpdaterState(state: UpdaterState): Promise<void> {
  await trackFileWrite(invoke("save_updater_state", { state }));
}
