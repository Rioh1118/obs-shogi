import { useEffect, useMemo } from "react";
import { useEngine } from "@/entities/engine";
import { startWarningBody } from "@/app/providers/bridges/startWarningNotice";
import { useEngineSettingsAction } from "@/app/providers/bridges/useEngineSettingsAction";
import { useStandingNotice, type StandingNotice } from "@/app/providers/bridges/useStandingNotice";

export function EngineStartWarningBridge() {
  const { state } = useEngine();
  const openSettings = useEngineSettingsAction();
  const { phase, startWarnings } = state;
  const hasWarnings = phase === "ready" && startWarnings.length > 0;

  const notice = useMemo<StandingNotice | null>(() => {
    const body = hasWarnings ? startWarningBody(startWarnings) : null;
    if (!body) return null;
    return {
      tier: "info",
      presentation: "toast",
      title: "保存した設定の一部を、そのままでは送っていません",
      body,
      actions: [openSettings],
    };
  }, [hasWarnings, startWarnings, openSettings]);

  useEffect(() => {
    if (hasWarnings) console.info("[engine] 送らなかった・変えて送った設定", startWarnings);
  }, [hasWarnings, startWarnings]);
  useStandingNotice("engine-start-warnings", notice);

  return null;
}
