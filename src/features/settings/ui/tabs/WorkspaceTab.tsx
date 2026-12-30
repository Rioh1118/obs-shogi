import IndexStatusSection from "@/features/settings/ui/workspace-tab/IndexStatusSection";
import WorkspaceRootSection from "@/features/settings/ui/workspace-tab/WorkspaceRootSection";
import "@/features/settings/ui/tabs/WorkspaceTab.scss";

export default function WorkspaceTab() {
  return (
    <div className="wsTab">
      <WorkspaceRootSection />
      <IndexStatusSection />
    </div>
  );
}
