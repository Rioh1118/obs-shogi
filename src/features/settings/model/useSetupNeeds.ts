import { useAppConfig } from "@/entities/app-config";
import { isPresetConfigured, useEnginePresets } from "@/entities/engine-presets";
import type { TabKey } from "@/features/settings/model/tabs";

/**
 * そのままではエンジンが動かないタブ。左の一覧に ⚠ を出す。
 *
 * **無くても動くもの（定跡、評価関数）では出さない。** いつも出ていると、直す必要があるときに読まれない。
 *
 * エンジン管理は、次のどれかで出す（`docs/spec/features/settings-tabs.md` の「⚠」）。
 * - エンジンのフォルダを選んでいない。中身は見ない。中身を読むのはタブを開いたとき
 *   （読めなかったことは、そのタブの中と、エンジンの起動の知らせが言う）
 * - 適用中のプリセットにエンジンが無い、適用していない、書けない
 */
export function useSetupNeeds(): ReadonlySet<TabKey> {
  const { config } = useAppConfig();
  const { state } = useEnginePresets();

  const needs = new Set<TabKey>();
  if (config !== null && !config.ai_root?.trim()) needs.add("engine");

  const applied = state.presets.find((preset) => preset.id === state.selectedPresetId);
  if (state.status === "ok" && (!state.writable || !applied || !isPresetConfigured(applied))) {
    needs.add("engine");
  }

  return needs;
}
