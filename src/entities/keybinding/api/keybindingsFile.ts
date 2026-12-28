import { invoke } from "@tauri-apps/api/core";
import { appConfigDir, join } from "@tauri-apps/api/path";
import { trackFileWrite } from "@/shared/lib/pendingWork";
import type { AsyncResult } from "@/shared/lib/result";
import type {
  KeybindingsEdit,
  KeybindingsFile,
  SaveOutcome,
  ShapeProblem,
} from "@/shared/api/wire.gen";

export type KeybindingsShapeProblem = ShapeProblem;
export type KeybindingsFileRead = KeybindingsFile;
export type KeybindingsSaveOutcome = SaveOutcome;
export type KeybindingsFileEdit = Omit<KeybindingsEdit, "append"> & {
  append: { command: string; key: string }[];
};

const KEYBINDINGS_FILE = "keybindings.json";

/**
 * `keybindings.json` を読み込む。ファイルがない場合も、ファイルを作成しない。読み取れない場合も、
 * reject しないで `unreadable` を返す
 */
export async function loadKeybindingsFile(): Promise<KeybindingsFileRead> {
  return invoke<KeybindingsFileRead>("load_keybindings");
}

/**
 * ファイルの項目が `edit.expected` と一致する場合だけ、変更を適用して書き込む。書き込みに失敗した
 * 場合は reject して、ファイルを変更しない
 */
export async function saveKeybindingsFile(
  edit: KeybindingsFileEdit,
): Promise<KeybindingsSaveOutcome> {
  return trackFileWrite(invoke<KeybindingsSaveOutcome>("save_keybindings", { edit }));
}

export async function keybindingsFilePath(): Promise<string> {
  return join(await appConfigDir(), KEYBINDINGS_FILE);
}

/**
 * OS のファイル管理ソフトで `keybindings.json` の場所を開く。ファイルがない場合は、設定のフォルダを
 * 開く
 */
export async function openKeybindingsLocation(): AsyncResult<void> {
  try {
    await invoke("open_keybindings_location");
    return { success: true, data: undefined };
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}
