import { invoke } from "@tauri-apps/api/core";
import { appConfigDir, join } from "@tauri-apps/api/path";
import { trackFileWrite } from "@/shared/lib/pendingWork";
import type { AsyncResult } from "@/shared/lib/result";

export type KeybindingsShapeProblem =
  "notAnObject" | "keybindingsNotAnArray" | "versionNotAPositiveInteger";

/**
 * `keybindings.json` を読み込んだ結果。
 * - `missing`: ファイルがない
 * - `invalidJson`: JSON として読み取れない。`column` は、行の中の文字の数で数えた位置である
 * - `wrongShape`: JSON として読み取れるが、形式が異なる
 * - `unreadable`: ファイルを読み取れない。`reason` は開発者向けの文である
 *
 * `entries` の内容は検査していない
 */
export type KeybindingsFileRead =
  | { stage: "missing" }
  | { stage: "read"; version: number; entries: unknown[] }
  | { stage: "invalidJson"; line: number; column: number }
  | { stage: "wrongShape"; problem: KeybindingsShapeProblem }
  | { stage: "unreadable"; reason: string };

/**
 * ファイルの項目の変更。`expected` は、変更の計画に使用した全部の項目で、ファイルがない場合は
 * `null` である。`remove` は、削除する項目の、0から数えた番号である。`append` は、末尾に追加する
 * 項目である
 */
export type KeybindingsFileEdit = {
  expected: unknown[] | null;
  remove: number[];
  append: { command: string; key: string }[];
};

/**
 * 書き込みの結果。`file` は、その時点のファイルの内容である。
 * - `conflict`: ファイルの項目が `expected` と異なるので、書き込んでいない
 * - `blocked`: 編集できない状態のファイルなので、書き込んでいない
 */
export type KeybindingsSaveOutcome =
  | { outcome: "saved"; file: KeybindingsFileRead }
  | { outcome: "conflict"; file: KeybindingsFileRead }
  | { outcome: "blocked"; file: KeybindingsFileRead };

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
