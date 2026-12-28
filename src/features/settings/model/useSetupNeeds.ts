import { useAppConfig } from "@/entities/app-config";
import { isPresetConfigured, useEnginePresets } from "@/entities/engine-presets";
import type { TabKey } from "@/features/settings/model/tabs";

/** 設定しないとエンジンを使用できない項目がある、設定のタブを返す。設定とプリセットの読み込みが完了するまでは含めない。 */
export function useSetupNeeds(): ReadonlySet<TabKey> {
  const { config } = useAppConfig();
  const { state } = useEnginePresets();

  const needs = new Set<TabKey>();
  if (config !== null && !config.engine_root?.trim()) needs.add("engine");

  const applied = state.presets.find((preset) => preset.id === state.selectedPresetId);
  if (state.status === "ok" && (!state.writable || !applied || !isPresetConfigured(applied))) {
    needs.add("engine");
  }

  return needs;
}
