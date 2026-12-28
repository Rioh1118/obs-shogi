import { useLayoutEffect, useMemo, useRef, useState, type SyntheticEvent } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import "@/features/settings/ui/tabs/DisplayTab.scss";

import IconButton from "@/shared/ui/IconButton";
import DisplayModePreview from "@/features/settings/ui/tabs/DisplayModePreview";
import InlineNotice from "@/shared/ui/notification/InlineNotice";
import { SCheckbox, SField, SSection, SSelect } from "@/features/settings/ui/kit";
import SRadioGroup from "@/features/settings/ui/kit/SRadioGroup";
import { useAppConfig, type DisplayConfigPatch } from "@/entities/app-config";
import {
  DOCK_VIEWS,
  dockViewLabel,
  moveDockTab,
  knownDockViews,
  resolveDockTabs,
  resolveStartupTab,
  toggleDockTab,
  type DockViewMeta,
} from "@/entities/dock";
import type { DockViewType } from "@/shared/lib/router/useURLParams";
import { ANALYSIS_DISPLAY_MODES, resolveAnalysisDisplayMode } from "@/entities/analysis";

type RowControl = "toggle" | "up" | "down";

const FALLBACK: Record<RowControl, RowControl[]> = {
  toggle: ["toggle"],
  up: ["up", "down", "toggle"],
  down: ["down", "up", "toggle"],
};

// WebKit は、フォーカスがある要素が DOM から削除されると、フォーカスを `<body>` に移動する。チェックを変更した行は、別の一覧に移動して、
// 要素が作成し直される。
function useRowFocus(tabs: readonly DockViewType[]) {
  const listRef = useRef<HTMLUListElement>(null);
  const pending = useRef<{
    key: DockViewType;
    control: RowControl;
    before: readonly DockViewType[];
  } | null>(null);

  useLayoutEffect(() => {
    const target = pending.current;
    if (!target || target.before === tabs) return;
    pending.current = null;

    const row = listRef.current?.querySelector(`[data-dock-view="${target.key}"]`);
    for (const control of FALLBACK[target.control]) {
      const el = row?.querySelector<HTMLInputElement | HTMLButtonElement>(
        `[data-row-control="${control}"]`,
      );
      if (el && !el.disabled) {
        el.focus();
        return;
      }
    }
  }, [tabs]);

  const remember = (event: SyntheticEvent<HTMLElement>, key: DockViewType, control: RowControl) => {
    pending.current =
      document.activeElement === event.currentTarget ? { key, control, before: tabs } : null;
  };
  const forget = () => {
    pending.current = null;
  };

  return { listRef, remember, forget };
}

const STARTUP_LAST = "last";

export default function DisplayTab() {
  const { config, setDisplayConfig } = useAppConfig();
  const [error, setError] = useState<string | null>(null);

  const tabs = useMemo(
    () => resolveDockTabs(config?.dock_tabs, config?.dock_tabs_known),
    [config?.dock_tabs, config?.dock_tabs_known],
  );
  const hidden = useMemo<DockViewMeta[]>(
    () => DOCK_VIEWS.filter((view) => !tabs.includes(view.key)),
    [tabs],
  );

  const startupTab = resolveStartupTab(tabs, config?.dock_startup_tab);
  const showEvaluationBar = config?.show_evaluation_bar === true;
  const displayMode = resolveAnalysisDisplayMode(config?.analysis_display_mode);

  const rowFocus = useRowFocus(tabs);

  const save = async (patch: DisplayConfigPatch) => {
    const result = await setDisplayConfig(patch);
    setError(result.success ? null : result.error);
    return result.success;
  };

  const saveTabs = async (nextTabs: DockViewType[]) => {
    const saved = await save({
      dock_tabs: nextTabs,
      dock_tabs_known: knownDockViews(),
      dock_startup_tab: resolveStartupTab(nextTabs, config?.dock_startup_tab),
    });
    if (!saved) rowFocus.forget();
  };

  const pressRow = (
    event: SyntheticEvent<HTMLElement>,
    key: DockViewType,
    control: RowControl,
    nextTabs: DockViewType[],
  ) => {
    rowFocus.remember(event, key, control);
    void saveTabs(nextTabs);
  };

  return (
    <div className="displayTab">
      {error && (
        <InlineNotice
          tier="warning"
          title="表示の設定を保存できませんでした"
          body={`${error} もう一度押してください。`}
        />
      )}

      <SSection title="ドックのタブ" description="盤の下のドックに出す面と、その並び順">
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

      <SSection title="起動時に開くタブ">
        <SRadioGroup
          name="dock-startup"
          value={startupTab === null ? STARTUP_LAST : "fixed"}
          onChange={(value) => save({ dock_startup_tab: value === STARTUP_LAST ? null : tabs[0] })}
          options={[
            { value: STARTUP_LAST, label: "前回のもの", description: "最後に見ていたタブを開く" },
            { value: "fixed", label: "決めておく", description: "いつも同じタブを開く" },
          ]}
        />

        {startupTab !== null && (
          <SField label="開くタブ" inline>
            <SSelect
              value={startupTab}
              onChange={(e) => save({ dock_startup_tab: e.target.value })}
              options={tabs.map((key) => ({ value: key, label: dockViewLabel(key) }))}
            />
          </SField>
        )}
      </SSection>

      <SSection title="検討ビュー" description="ドックの検討タブに出るもの">
        <SField label="候補手の見せ方" hint="どちらの見せ方でも最善手は1行目に出ます。">
          <SRadioGroup
            name="analysis-display-mode"
            layout="grid"
            columns={2}
            value={displayMode}
            onChange={(value) => save({ analysis_display_mode: value })}
            options={ANALYSIS_DISPLAY_MODES.map((m) => ({
              value: m.key,
              label: m.label,
              description: (
                <>
                  <DisplayModePreview mode={m.key} />
                  <span className="displayTab__modeHint">{m.hint}</span>
                </>
              ),
            }))}
          />
        </SField>

        <SField hint="目盛が ±3000 の線形で勝率と対応しないため、初期値では出しません。">
          <SCheckbox
            checked={showEvaluationBar}
            onChange={(e) => save({ show_evaluation_bar: e.target.checked })}
          >
            評価値バーを出す
          </SCheckbox>
        </SField>
      </SSection>
    </div>
  );
}
