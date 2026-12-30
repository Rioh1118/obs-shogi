import { useMemo } from "react";
import { useAppConfig } from "@/entities/app-config";
import { resolveDockTabs, resolveDockView } from "@/entities/dock";
import { useURLParams, type DockViewType } from "@/shared/lib/router/useURLParams";

/** ドックのタブの一覧と、表示しているタブを返す。URL に値がない場合は、設定の値で決定する。 */
export function useDockView(): { tabs: DockViewType[]; active: DockViewType } {
  const { params } = useURLParams();
  const { config } = useAppConfig();

  const tabs = useMemo(
    () => resolveDockTabs(config?.dock_tabs, config?.dock_tabs_known),
    [config?.dock_tabs, config?.dock_tabs_known],
  );
  const active = resolveDockView(tabs, {
    fromUrl: params.dock,
    startupTab: config?.dock_startup_tab,
    lastTab: config?.dock_last_tab,
  });
  return { tabs, active };
}
