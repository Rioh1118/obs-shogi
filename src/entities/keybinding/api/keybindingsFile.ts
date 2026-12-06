import { invoke } from "@tauri-apps/api/core";
import { appConfigDir, join } from "@tauri-apps/api/path";
import { trackFileWrite } from "@/shared/lib/pendingWork";

/** 形が違うと読んだ理由。Rust の `ShapeProblem` と同じ名前 */
export type KeybindingsShapeProblem =
  "notAnObject" | "keybindingsNotAnArray" | "versionNotAPositiveInteger";

/**
 * `keybindings.json` を読んだ結果。Rust の `settings::keybindings::KeybindingsFile` と同じ形
 * （線の形は Rust の `every_stage_goes_on_the_wire_in_camel_case` が見る）
 */
export type KeybindingsFileRead =
  | { stage: "missing" }
  | { stage: "read"; version: number; entries: unknown[] }
  | { stage: "invalidJson"; line: number; column: number }
  | { stage: "wrongShape"; problem: KeybindingsShapeProblem }
  | { stage: "unreadable"; reason: string };

/**
 * 書き換え。`expected` は計画に使った件（無いファイルなら `null`）、`remove` はその件の番号（0 から）、
 * `append` は末尾に足す件。Rust の `KeybindingsEdit` と同じ形
 */
export type KeybindingsFileEdit = {
  expected: unknown[] | null;
  remove: number[];
  append: { command: string; key: string }[];
};

/**
 * 書いた結果。どれも、その時点で読んだファイルを持つ。Rust の `SaveOutcome` と同じ形
 * （線の形は Rust の `the_edit_and_the_outcome_go_on_the_wire_in_camel_case` が見る）
 */
export type KeybindingsSaveOutcome =
  | { outcome: "saved"; file: KeybindingsFileRead }
  /** 計画の後に外で書き換えられていた。何も書いていない */
  | { outcome: "conflict"; file: KeybindingsFileRead }
  /** 編集を止める状態（読めない・JSON として読めない・形が違う・新しい版）。何も書いていない */
  | { outcome: "blocked"; file: KeybindingsFileRead };

/** 置き場。Rust の `KEYBINDINGS_FILE` と同じ */
const KEYBINDINGS_FILE = "keybindings.json";

/** 設定ディレクトリの `keybindings.json` を読む。何も書かない。無くても作らない */
export async function loadKeybindingsFile(): Promise<KeybindingsFileRead> {
  return invoke<KeybindingsFileRead>("load_keybindings");
}

/**
 * 読み直して、件が `edit.expected` と同じときだけ書き換えを当てて書く。書けなければ投げる（ファイルは前のまま）
 */
export async function saveKeybindingsFile(
  edit: KeybindingsFileEdit,
): Promise<KeybindingsSaveOutcome> {
  return trackFileWrite(invoke<KeybindingsSaveOutcome>("save_keybindings", { edit }));
}

/** `keybindings.json` の場所。「ファイルの場所を開く」で OS のファイルの一覧に出す */
export async function keybindingsFilePath(): Promise<string> {
  return join(await appConfigDir(), KEYBINDINGS_FILE);
}
