import { isPresetConfigured, type EnginePreset } from "@/entities/engine-presets/model/types";
import type { EngineRuntimeConfig } from "@/entities/engine";

/**
 * プリセットを、エンジンの起動の設定に変換する。エンジンのパスがない場合は `null` を返す。
 *
 * 検討で定跡を使用しない場合も、定跡のパスがあれば `book` に設定して、`useInAnalysis` を偽にする。
 */
export function runtimeConfigOf(preset: EnginePreset): EngineRuntimeConfig | null {
  if (!isPresetConfigured(preset)) return null;

  const evalPath = preset.evalFilePath.trim();
  const bookPath = (preset.bookFilePath ?? "").trim();
  return {
    enginePath: preset.enginePath,
    evalPath: evalPath || null,
    book: bookPath ? { path: bookPath, useInAnalysis: preset.bookEnabled } : null,
    values: preset.options,
  };
}
