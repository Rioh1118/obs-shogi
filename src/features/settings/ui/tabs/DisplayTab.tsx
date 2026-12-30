import { useMemo } from "react";
import "@/features/settings/ui/tabs/DisplayTab.scss";

import { useAppConfig } from "@/entities/app-config";
import { resolveDockTabs, resolveStartupTab } from "@/entities/dock";
import { useSaveDisplayConfig } from "@/features/settings/model/useSaveDisplayConfig";
import { AnalysisViewSection } from "@/features/settings/ui/display-tab/AnalysisViewSection";
import { DockTabsSection } from "@/features/settings/ui/display-tab/DockTabsSection";
import { StartupTabSection } from "@/features/settings/ui/display-tab/StartupTabSection";
import { WorkspaceLayoutSection } from "@/features/settings/ui/display-tab/WorkspaceLayoutSection";
import InlineNotice from "@/shared/ui/notification/InlineNotice";

export default function DisplayTab() {
  const { config } = useAppConfig();
  const { save, error } = useSaveDisplayConfig();

  const tabs = useMemo(
    () => resolveDockTabs(config?.dock_tabs, config?.dock_tabs_known),
    [config?.dock_tabs, config?.dock_tabs_known],
  );

  return (
    <div className="displayTab">
      {error && (
        <InlineNotice
          tier="warning"
          title="表示の設定を保存できませんでした"
          body={`${error} もう一度押してください。`}
        />
      )}

      <WorkspaceLayoutSection save={save} />
      <AnalysisViewSection save={save} />
      <DockTabsSection tabs={tabs} savedStartupTab={config?.dock_startup_tab} save={save} />
      <StartupTabSection
        tabs={tabs}
        startupTab={resolveStartupTab(tabs, config?.dock_startup_tab)}
        save={save}
      />
    </div>
  );
}
