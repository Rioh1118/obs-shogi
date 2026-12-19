import { useMemo, type ReactNode } from "react";
import { useAnalysisStatus } from "@/entities/analysis";
import { useAppConfig } from "@/entities/app-config";
import { runtimeConfigOf, useEnginePresets } from "@/entities/engine-presets";
import { useEngineSfen } from "@/features/trial-board";
import { MateSearchProvider, resolveMateSearchLimit } from "@/entities/mate-search";

/**
 * 盤の局面、詰み探索に使うプリセット、検討の中断を `MateSearchProvider` へ渡す。
 * 検討盤の反則の局面は渡さない（`null`）。
 *
 * `entities/mate-search` に読ませない。読ませると `entities` どうしの横断が4本増える
 * （`src/__tests__/crossSliceImports.ts`）。
 *
 * `AnalysisPositionGate` の内側に置く。詰み探索を始めるときに検討の意思を下ろす
 */
export function MateSearchGate({ children }: { children: ReactNode }) {
  const { sfen } = useEngineSfen();
  const { config } = useAppConfig();
  const { state: presets } = useEnginePresets();
  const { state: analysis, stopAnalysis } = useAnalysisStatus();

  const presetId = config?.mate_preset_id ?? null;
  // 削除したプリセットの ID が残っていれば、指定が無いのと同じ
  const preset = presets.presets.find((p) => p.id === presetId) ?? null;
  const engine = useMemo(() => (preset ? runtimeConfigOf(preset) : null), [preset]);

  return (
    <MateSearchProvider
      currentSfen={sfen}
      presetChosen={preset !== null}
      engine={engine}
      limitMs={resolveMateSearchLimit(config?.mate_search_limit).ms}
      analysisBusy={analysis.isAnalyzing || analysis.starting}
      stopAnalysis={stopAnalysis}
    >
      {children}
    </MateSearchProvider>
  );
}
