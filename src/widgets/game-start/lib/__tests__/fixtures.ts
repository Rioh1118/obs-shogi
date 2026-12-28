import type { EnginePreset } from "@/entities/engine-presets";

export function preset(id: string, label: string, patch: Partial<EnginePreset> = {}): EnginePreset {
  return {
    id,
    label,
    profileName: "",
    enginePath: `/engines/${id}`,
    evalFilePath: "",
    bookEnabled: false,
    bookFilePath: null,
    options: {},
    ...patch,
  };
}
