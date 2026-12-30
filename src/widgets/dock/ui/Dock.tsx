import type { ComponentType } from "react";
import { useAppConfig } from "@/entities/app-config";
import { useDockView } from "@/features/dock-view";
import { useURLParams, type DockViewType } from "@/shared/lib/router/useURLParams";
import { AppErrorBoundary, BOUNDARY_LABELS } from "@/shared/ui/AppErrorBoundary";
import { ErrorFallbackBody, RETRY_LABEL } from "@/shared/ui/error-fallback/ErrorFallbackBody";
import { FloatingErrorFallback } from "@/shared/ui/error-fallback/FloatingErrorFallback";
import type { DockViewBindings } from "@/widgets/dock/model/bindings";
import { DOCK_PANEL_ID, dockTabId } from "@/widgets/dock/model/elementIds";
import { DockTabs } from "@/widgets/dock/ui/DockTabs";
import "@/widgets/dock/ui/Dock.scss";

/** ドック。`actions` は全部のタブで表示する操作で、ビューとは別のエラーバウンダリで囲む。 */
function Dock({ views, actions: Actions }: { views: DockViewBindings; actions: ComponentType }) {
  const { updateParams } = useURLParams();
  const { setDisplayConfig } = useAppConfig();
  const { tabs, active } = useDockView();
  const { Body, Controls, boundary, fallbackHint } = views[active];

  const selectTab = (key: DockViewType) => {
    updateParams({ dock: key }, { replace: true });
    void setDisplayConfig({ dock_last_tab: key }); // async-result-ignored: 失敗しても、選択しているタブは URL に残る
  };

  return (
    <section className="dock">
      <DockTabs tabs={tabs} active={active} onSelect={selectTab} />

      <AppErrorBoundary
        label={boundary}
        resetKeys={[active]}
        fallback={(view) => (
          <div className="dock__body">
            <ErrorFallbackBody {...view} hint={fallbackHint} />
          </div>
        )}
      >
        {Controls && <Controls />}
        <div
          className="dock__body"
          role="tabpanel"
          id={DOCK_PANEL_ID}
          aria-labelledby={dockTabId(active)}
        >
          <Body />
        </div>
      </AppErrorBoundary>

      <AppErrorBoundary
        label={BOUNDARY_LABELS.dockActions}
        fallback={(view) => (
          <FloatingErrorFallback {...view} hint={`「${RETRY_LABEL}」を押すと描き直します。`} />
        )}
      >
        <div className="dock__actions">
          <Actions />
        </div>
      </AppErrorBoundary>
    </section>
  );
}

export default Dock;
