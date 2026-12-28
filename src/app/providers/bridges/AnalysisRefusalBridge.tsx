import { useEffect, useRef } from "react";
import { refusalNeedsRestart, useAnalysisStatus } from "@/entities/analysis";
import { useEngine } from "@/entities/engine";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import { useEngineSettingsAction } from "@/app/providers/bridges/useEngineSettingsAction";

const ANALYSIS_REFUSAL = "analysis-refusal";

export function AnalysisRefusalBridge() {
  const { state } = useAnalysisStatus();
  const { initialize } = useEngine();
  const { notify, dismissByKey } = useNotify();
  const openSettings = useEngineSettingsAction();
  const { error } = state;

  const startAgain = useRef(initialize);
  useEffect(() => {
    startAgain.current = initialize;
  }, [initialize]);

  useEffect(() => {
    if (!error) return;

    const action = refusalNeedsRestart(error)
      ? {
          label: "再起動",
          run: async () => {
            await startAgain.current();
          },
        }
      : openSettings;
    notify({
      tier: "warning",
      presentation: "banner",
      dismissKey: ANALYSIS_REFUSAL,
      title: "検討を続けられません",
      body: error,
      actions: [action],
    });
    return () => dismissByKey(ANALYSIS_REFUSAL);
  }, [error, openSettings, notify, dismissByKey]);

  return null;
}
