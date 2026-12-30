import { useMemo } from "react";
import { pickTopCandidate } from "@/entities/analysis";
import type { AnalysisCandidate } from "@/entities/engine";
import { useEnginePresets } from "@/entities/engine-presets";
import { useOpenSettings } from "@/features/settings/model/useOpenSettings";
import StatsSection from "@/widgets/analysis-pane/ui/StatsSection";
import "@/widgets/analysis-pane/ui/AnalysisMeta.scss";

/** 検討の統計と、使用しているエンジン。エンジンの名前を押すと、設定の「エンジン」タブを開く。 */
export function AnalysisMeta({ candidates }: { candidates: readonly AnalysisCandidate[] }) {
  const { selectedPreset } = useEnginePresets();
  const openSettings = useOpenSettings();

  const searchStats = useMemo(() => {
    const top = pickTopCandidate([...candidates]);
    if (!top || top.from_book) return null;
    return { depth: top.depth ?? null, nodes: top.nodes ?? null, time_ms: top.time_ms ?? null };
  }, [candidates]);

  return (
    <div className="analysis-meta">
      <StatsSection searchStats={searchStats} />
      <button
        type="button"
        className="analysis-meta__engine"
        title="「設定」の「エンジン」タブを開く"
        onClick={() => openSettings("engine")}
      >
        {selectedPreset ? `エンジン: ${selectedPreset.label}` : "エンジンを選択"}
      </button>
    </div>
  );
}
