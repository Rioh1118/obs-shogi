import { invoke } from "@tauri-apps/api/core";
import { appConfigDir, join } from "@tauri-apps/api/path";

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

/** 置き場。Rust の `KEYBINDINGS_FILE` と同じ */
const KEYBINDINGS_FILE = "keybindings.json";

/** 設定ディレクトリの `keybindings.json` を読む。何も書かない。無くても作らない */
export async function loadKeybindingsFile(): Promise<KeybindingsFileRead> {
  return invoke<KeybindingsFileRead>("load_keybindings");
}

/** `keybindings.json` の場所。「ファイルの場所を開く」で OS のファイルの一覧に出す */
export async function keybindingsFilePath(): Promise<string> {
  return join(await appConfigDir(), KEYBINDINGS_FILE);
}
