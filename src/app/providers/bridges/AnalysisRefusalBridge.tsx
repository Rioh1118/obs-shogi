import { useMemo } from "react";
import { refusalNeedsRestart, useAnalysisStatus } from "@/entities/analysis";
import { useEngine } from "@/entities/engine";
import { useEngineSettingsAction } from "@/app/providers/bridges/useEngineSettingsAction";
import { useLatestCallback } from "@/app/providers/bridges/useLatestCallback";
import { useStandingNotice, type StandingNotice } from "@/app/providers/bridges/useStandingNotice";

export function AnalysisRefusalBridge() {
  const { state } = useAnalysisStatus();
  const { initialize } = useEngine();
  const openSettings = useEngineSettingsAction();
  const startAgain = useLatestCallback(initialize);
  const { error } = state;

  const notice = useMemo<StandingNotice | null>(() => {
    if (!error) return null;
    return {
      tier: "warning",
      presentation: "banner",
      title: "検討を続けられません",
      body: error,
      actions: [refusalNeedsRestart(error) ? { label: "再起動", run: startAgain } : openSettings],
    };
  }, [error, openSettings, startAgain]);
  useStandingNotice("analysis-refusal", notice);

  return null;
}
