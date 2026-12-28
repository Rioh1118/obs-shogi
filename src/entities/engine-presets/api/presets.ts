import { invoke } from "@tauri-apps/api/core";
import type { EnginePreset } from "@/entities/engine-presets/model/types";
import type { LoadedPresets as RustLoadedPresets } from "@/shared/api/wire.gen";
import { trackFileWrite } from "@/shared/lib/pendingWork";

export type LoadedPresets = Omit<RustLoadedPresets, "presets"> & { presets: EnginePreset[] };

/**
 * プリセットのファイルを読み込む。Rust は、旧い形式のファイルを現在の形式に移行して書き込み、
 * 読み取れない形式のファイルを別の名前に移動する
 */
export async function loadPresets(): Promise<LoadedPresets> {
  return invoke<LoadedPresets>("load_presets");
}

/**
 * プリセットのファイルを保存して、新しい `revision` を返す。
 *
 * `expectedRevision` には、`loadPresets` または直前の `savePresets` が返した値を渡す。ディスクの
 * 内容が異なる場合は、保存しないで reject する。reject の値は `asSaveFailure` で変換する。
 */
export async function savePresets(
  presets: EnginePreset[],
  expectedRevision: string | null,
): Promise<string> {
  return trackFileWrite(invoke<string>("save_presets", { presets, expectedRevision }));
}
