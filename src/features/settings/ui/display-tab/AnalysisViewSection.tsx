import { ANALYSIS_DISPLAY_MODES, resolveAnalysisDisplayMode } from "@/entities/analysis";
import { useAppConfig } from "@/entities/app-config";
import type { SaveDisplayConfig } from "@/features/settings/model/useSaveDisplayConfig";
import DisplayModePreview from "@/features/settings/ui/display-tab/DisplayModePreview";
import { SCheckbox, SField, SSection } from "@/features/settings/ui/kit";
import SRadioGroup from "@/features/settings/ui/kit/SRadioGroup";

export function AnalysisViewSection({ save }: { save: SaveDisplayConfig }) {
  const { config } = useAppConfig();

  return (
    <SSection title="候補手の表示">
      <SRadioGroup
        name="analysis-display-mode"
        layout="card"
        value={resolveAnalysisDisplayMode(config?.analysis_display_mode)}
        onChange={(value) => save({ analysis_display_mode: value })}
        options={ANALYSIS_DISPLAY_MODES.map((m) => ({
          value: m.key,
          label: m.label,
          description: (
            <>
              <DisplayModePreview mode={m.key} />
              <span className="displayTab__modeHint">{m.hint}</span>
            </>
          ),
        }))}
      />

      <SField hint="目盛が ±3000 の線形で勝率と対応しないため、初期値では表示しません。">
        <SCheckbox
          checked={config?.show_evaluation_bar === true}
          onChange={(e) => save({ show_evaluation_bar: e.target.checked })}
        >
          評価値バーを表示する
        </SCheckbox>
      </SField>
    </SSection>
  );
}
