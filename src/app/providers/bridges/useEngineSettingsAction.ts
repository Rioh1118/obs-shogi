import { useEffect, useMemo, useRef } from "react";
import type { NotifyAction } from "@/shared/lib/notification/types";
import { useURLParams } from "@/shared/lib/router/useURLParams";

export function useEngineSettingsAction(): NotifyAction {
  const { openModal } = useURLParams();
  const openSettings = useRef(openModal);

  useEffect(() => {
    openSettings.current = openModal;
  }, [openModal]);

  return useMemo(
    () => ({
      label: "設定を開く",
      run: () => openSettings.current("settings", { tab: "engine" }),
      failureBody: "画面右上の「設定」を押し、「エンジン管理」を選択してください。",
    }),
    [],
  );
}
