import { useEffect } from "react";
import { useEngine } from "@/entities/engine";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import { startWarningBody } from "@/app/providers/bridges/startWarningNotice";
import { useEngineSettingsAction } from "@/app/providers/bridges/useEngineSettingsAction";

const ENGINE_START_WARNINGS = "engine-start-warnings";

export function EngineStartWarningBridge() {
  const { state } = useEngine();
  const { notify, dismissByKey } = useNotify();
  const openSettings = useEngineSettingsAction();

  const { phase, startWarnings } = state;

  useEffect(() => {
    if (phase !== "ready" || startWarnings.length === 0) return;
    console.info("[engine] 送らなかった・変えて送った設定", startWarnings);
    const body = startWarningBody(startWarnings);
    if (!body) return;
    notify({
      tier: "info",
      presentation: "toast",
      dismissKey: ENGINE_START_WARNINGS,
      title: "保存した設定の一部を、そのままでは送っていません",
      body,
      actions: [openSettings],
    });
    return () => dismissByKey(ENGINE_START_WARNINGS);
  }, [phase, startWarnings, openSettings, notify, dismissByKey]);

  return null;
}
