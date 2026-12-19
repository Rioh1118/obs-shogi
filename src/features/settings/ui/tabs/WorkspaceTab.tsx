import "@/features/settings/ui/tabs/WorkspaceTab.scss";

import IndexStatusSection from "@/features/settings/ui/workspace-tab/IndexStatusSection";
import WorkspaceRootSection from "@/features/settings/ui/workspace-tab/WorkspaceRootSection";
import AppUpdateSection from "@/features/settings/ui/workspace-tab/AppUpdateSection";

export default function WorkspaceTab() {
  return (
    <div className="wsTab">
      <IndexStatusSection />
      <WorkspaceRootSection />
      <AppUpdateSection />
    </div>
  );
}
