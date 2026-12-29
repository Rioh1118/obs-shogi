import { useMemo, type ComponentType } from "react";
import { useAppConfig } from "@/entities/app-config";
import { resolveDockTabs, resolveDockView } from "@/entities/dock";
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
  const { params, updateParams } = useURLParams();
  const { config, setDisplayConfig } = useAppConfig();

  const tabs = useMemo(
    () => resolveDockTabs(config?.dock_tabs, config?.dock_tabs_known),
    [config?.dock_tabs, config?.dock_tabs_known],
  );
  const active = resolveDockView(tabs, {
    fromUrl: params.dock,
    startupTab: config?.dock_startup_tab,
    lastTab: config?.dock_last_tab,
  });
  const { Body, Controls, Meta, boundary, fallbackHint } = views[active];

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
        {Meta && (
          <div className="dock__meta">
            <Meta />
          </div>
        )}
      </AppErrorBoundary>

      <AppErrorBoundary
        label={BOUNDARY_LABELS.dockActions}
        fallback={(view) => (
          <FloatingErrorFallback {...view} hint={`「${RETRY_LABEL}」を押すと描き直します。`} />
        )}
      >
        <div className="dock__actions">
          <span className="dock__divider" aria-hidden="true" />
          <Actions />
        </div>
      </AppErrorBoundary>
    </section>
  );
}

export default Dock;
