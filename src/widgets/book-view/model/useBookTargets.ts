import { useAppConfig } from "@/entities/app-config";
import { bookInUse, useEnginePresets } from "@/entities/engine-presets";
import { bookOpenTargets } from "@/widgets/book-view/lib/openTargets";

/** 選択しているプリセットの定跡と、最近開いた定跡の一覧を返す。 */
export function useBookTargets() {
  const { config } = useAppConfig();
  const { state } = useEnginePresets();
  const preset = state.presets.find((p) => p.id === state.selectedPresetId) ?? null;

  return bookOpenTargets({
    presetBookPath: preset && bookInUse(preset) ? preset.bookFilePath : null,
    presetName: preset?.label ?? null,
    recents: config?.book_recent_paths,
  });
}
