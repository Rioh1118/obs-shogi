import type { EnginePreset } from "@/entities/engine-presets";

/** 設定の揃ったプリセット。`enginePath` を空にすると揃っていないプリセットになる */
export function preset(id: string, label: string, patch: Partial<EnginePreset> = {}): EnginePreset {
  return {
    id,
    label,
    aiName: "",
    enginePath: `/engines/${id}`,
    evalFilePath: "",
    bookEnabled: false,
    bookFilePath: null,
    options: {},
    ...patch,
  };
}
