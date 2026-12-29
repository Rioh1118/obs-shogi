import type { KeyboardEvent } from "react";
import { dockViewLabel } from "@/entities/dock";
import { isUnmodified } from "@/shared/lib/keyEvent";
import type { DockViewType } from "@/shared/lib/router/useURLParams";
import { DOCK_PANEL_ID, dockTabId } from "@/widgets/dock/model/elementIds";

const ARROW_STEP: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1 };

type Props = {
  tabs: readonly DockViewType[];
  active: DockViewType;
  /** 選択しているタブをもう一度選択した場合は、呼び出さない。 */
  onSelect: (key: DockViewType) => void;
};

/** ドックのタブの一覧。WAI-ARIA の `tablist` の要求に従って、矢印キーで隣のタブに移動する。 */
export function DockTabs({ tabs, active, onSelect }: Props) {
  const select = (key: DockViewType) => {
    if (key !== active) onSelect(key);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = ARROW_STEP[event.key];
    if (step === undefined || !isUnmodified(event) || tabs.length < 2) return;

    event.preventDefault();
    const next = tabs[(tabs.indexOf(active) + step + tabs.length) % tabs.length];
    select(next);
    event.currentTarget.querySelector<HTMLButtonElement>(`#${dockTabId(next)}`)?.focus();
  };

  return (
    <div className="dock__tabs" role="tablist" aria-label="ドック" onKeyDown={handleKeyDown}>
      {tabs.map((key) => (
        <button
          key={key}
          type="button"
          role="tab"
          id={dockTabId(key)}
          aria-selected={key === active}
          aria-controls={DOCK_PANEL_ID}
          tabIndex={key === active ? 0 : -1}
          className={`dock__tab ${key === active ? "dock__tab--active" : ""}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => select(key)}
        >
          {dockViewLabel(key)}
        </button>
      ))}
    </div>
  );
}
