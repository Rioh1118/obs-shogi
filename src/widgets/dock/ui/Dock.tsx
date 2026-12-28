import { useMemo, type ComponentType, type KeyboardEvent } from "react";
import { useURLParams, type DockViewType } from "@/shared/lib/router/useURLParams";
import { AppErrorBoundary, BOUNDARY_LABELS } from "@/shared/ui/AppErrorBoundary";
import { ErrorFallbackBody, RETRY_LABEL } from "@/shared/ui/error-fallback/ErrorFallbackBody";
import { FloatingErrorFallback } from "@/shared/ui/error-fallback/FloatingErrorFallback";
import { useAppConfig } from "@/entities/app-config";
import { dockViewLabel, resolveDockTabs, resolveDockView } from "@/entities/dock";
import type { DockViewBindings } from "@/widgets/dock/model/bindings";
import { isUnmodified } from "@/shared/lib/keyEvent";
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

  const binding = views[active];
  const { Body, Controls, Meta } = binding;

  // WAI-ARIA の `tablist` は、矢印キーで隣のタブに移動する操作を要求する。
  const handleTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!isUnmodified(event)) return;
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0 || tabs.length < 2) return;

    event.preventDefault();
    const next = tabs[(tabs.indexOf(active) + step + tabs.length) % tabs.length];
    selectTab(next);
    event.currentTarget.querySelector<HTMLButtonElement>(`#dock-tab-${next}`)?.focus();
  };

  const selectTab = (key: DockViewType) => {
    if (key === active) return;

    updateParams({ dock: key }, { replace: true });

    void setDisplayConfig({ dock_last_tab: key }); // async-result-ignored: 失敗しても、選択しているタブは URL に残る
  };

  return (
    <section className="dock">
      <div className="dock__tabs" role="tablist" aria-label="ドック" onKeyDown={handleTabKeyDown}>
        {tabs.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`dock-tab-${key}`}
            aria-selected={key === active}
            aria-controls="dock-panel"
            tabIndex={key === active ? 0 : -1}
            className={`dock__tab ${key === active ? "dock__tab--active" : ""}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => selectTab(key)}
          >
            {dockViewLabel(key)}
          </button>
        ))}
      </div>

      <AppErrorBoundary
        label={binding.boundary}
        resetKeys={[active]}
        fallback={(view) => (
          <div className="dock__body">
            <ErrorFallbackBody {...view} hint={binding.fallbackHint} />
          </div>
        )}
      >
        {Controls && <Controls />}
        <div
          className="dock__body"
          role="tabpanel"
          id="dock-panel"
          aria-labelledby={`dock-tab-${active}`}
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
