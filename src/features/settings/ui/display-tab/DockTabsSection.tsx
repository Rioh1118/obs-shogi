import type { SyntheticEvent } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

import {
  DOCK_VIEWS,
  dockViewLabel,
  knownDockViews,
  moveDockTab,
  resolveStartupTab,
  toggleDockTab,
} from "@/entities/dock";
import { useDockRowFocus, type DockRowControl } from "@/features/settings/model/useDockRowFocus";
import type { SaveDisplayConfig } from "@/features/settings/model/useSaveDisplayConfig";
import { SCheckbox, SSection } from "@/features/settings/ui/kit";
import type { DockViewType } from "@/shared/lib/router/useURLParams";
import IconButton from "@/shared/ui/IconButton";

type Props = {
  tabs: DockViewType[];
  savedStartupTab: string | null | undefined;
  save: SaveDisplayConfig;
};

export function DockTabsSection({ tabs, savedStartupTab, save }: Props) {
  const rowFocus = useDockRowFocus(tabs);
  const hidden = DOCK_VIEWS.filter((view) => !tabs.includes(view.key));

  const saveTabs = async (nextTabs: DockViewType[]) => {
    const saved = await save({
      dock_tabs: nextTabs,
      dock_tabs_known: knownDockViews(),
      dock_startup_tab: resolveStartupTab(nextTabs, savedStartupTab),
    });
    if (!saved) rowFocus.forget();
  };

  const pressRow = (
    event: SyntheticEvent<HTMLElement>,
    key: DockViewType,
    control: DockRowControl,
    nextTabs: DockViewType[],
  ) => {
    rowFocus.remember(event, key, control);
    void saveTabs(nextTabs);
  };

  return (
    <SSection title="タブ" description="検討と同じ場所に表示するタブと、その順序です。">
      <ul className="displayTab__tabs" ref={rowFocus.listRef}>
        {tabs.map((key, at) => {
          const removable = DOCK_VIEWS.find((view) => view.key === key)?.removable !== false;
          return (
            <li key={key} className="displayTab__row" data-dock-view={key}>
              <SCheckbox
                checked
                disabled={!removable}
                note={removable ? undefined : "外せません"}
                data-row-control="toggle"
                onChange={(e) => pressRow(e, key, "toggle", toggleDockTab(tabs, key))}
              >
                {dockViewLabel(key)}
              </SCheckbox>

              <span className="displayTab__order">
                <IconButton
                  title="上へ"
                  ariaLabel={`${dockViewLabel(key)}を上へ`}
                  disabled={at === 0}
                  data-row-control="up"
                  onClick={(e) => pressRow(e, key, "up", moveDockTab(tabs, key, -1))}
                >
                  <ChevronUp size={16} />
                </IconButton>
                <IconButton
                  title="下へ"
                  ariaLabel={`${dockViewLabel(key)}を下へ`}
                  disabled={at === tabs.length - 1}
                  data-row-control="down"
                  onClick={(e) => pressRow(e, key, "down", moveDockTab(tabs, key, 1))}
                >
                  <ChevronDown size={16} />
                </IconButton>
              </span>
            </li>
          );
        })}

        {hidden.map((meta) => (
          <li
            key={meta.key}
            className="displayTab__row displayTab__row--hidden"
            data-dock-view={meta.key}
          >
            <SCheckbox
              checked={false}
              data-row-control="toggle"
              onChange={(e) => pressRow(e, meta.key, "toggle", toggleDockTab(tabs, meta.key))}
            >
              {meta.label}
            </SCheckbox>
          </li>
        ))}
      </ul>
    </SSection>
  );
}
