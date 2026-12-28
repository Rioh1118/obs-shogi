import { useMemo, type ReactNode } from "react";
import { useAnalysisStatus } from "@/entities/analysis";
import { useAppConfig } from "@/entities/app-config";
import { runtimeConfigOf, useEnginePresets } from "@/entities/engine-presets";
import { useEngineSfen } from "@/features/trial-board";
import { MateSearchProvider, resolveMateSearchLimit } from "@/entities/mate-search";

/** 詰み探索を開始するときに検討を中断するので、`AnalysisPositionGate` の内側に配置する必要がある。 */
export function MateSearchGate({ children }: { children: ReactNode }) {
  const { sfen } = useEngineSfen();
  const { config } = useAppConfig();
  const { state: presets } = useEnginePresets();
  const { state: analysis, stopAnalysis } = useAnalysisStatus();

  const presetId = config?.mate_preset_id ?? null;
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
