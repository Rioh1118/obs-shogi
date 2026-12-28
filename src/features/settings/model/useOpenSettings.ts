import { useCallback } from "react";

import { useURLParams } from "@/shared/lib/router/useURLParams";
import type { TabKey } from "@/features/settings/model/tabs";

export function useOpenSettings(): (tab: TabKey) => void {
  const { openModal } = useURLParams();

  return useCallback((tab: TabKey) => openModal("settings", { tab }), [openModal]);
}
