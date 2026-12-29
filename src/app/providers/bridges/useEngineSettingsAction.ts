import { useMemo } from "react";
import { useOpenSettings } from "@/features/settings/model/useOpenSettings";
import type { NotifyAction } from "@/shared/lib/notification/types";
import { useLatestCallback } from "@/app/providers/bridges/useLatestCallback";

/** 設定の「エンジン管理」を開く、通知の操作を返す。戻り値は変わらない。 */
export function useEngineSettingsAction(): NotifyAction {
  const openSettings = useLatestCallback(useOpenSettings());

  return useMemo(
    () => ({
      label: "設定を開く",
      run: () => openSettings("engine"),
      failureBody: "画面右上の「設定」を押し、「エンジン管理」を選択してください。",
    }),
    [openSettings],
  );
}
