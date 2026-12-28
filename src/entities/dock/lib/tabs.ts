import type { DockViewType } from "@/shared/lib/router/useURLParams";
import { stringItems } from "@/shared/lib/stringItems";
import { DOCK_VIEWS, dockViewMeta } from "@/entities/dock/model/views";

function isDockViewType(value: unknown): value is DockViewType {
  return typeof value === "string" && DOCK_VIEWS.some((v) => v.key === value);
}

function isListed(tabs: readonly DockViewType[], value: unknown): value is DockViewType {
  return isDockViewType(value) && tabs.includes(value);
}

/**
 * 設定の値から、ドックに表示するビューの一覧を返す。一覧は1件以上である。
 *
 * `saved` の順序を保持して、定義にない値と重複を削除する。`saved` が配列ではない場合は、
 * `defaultVisible` が真のビューを返す。`known` にないビューのうち `defaultVisible` が真のビューと、
 * `removable` が偽のビューは、`saved` になくても末尾に追加する。
 */
export function resolveDockTabs(
  saved: readonly string[] | null | undefined,
  known: readonly string[] | null | undefined,
): DockViewType[] {
  const savedTabs = stringItems(saved);
  const knownTabs = stringItems(known) ?? [];
  const chosen =
    savedTabs === null
      ? DOCK_VIEWS.filter((v) => v.defaultVisible).map((v) => v.key)
      : savedTabs.filter(isDockViewType);

  const tabs: DockViewType[] = [];
  for (const key of chosen) {
    if (!tabs.includes(key)) tabs.push(key);
  }

  if (savedTabs !== null) {
    for (const view of DOCK_VIEWS) {
      if (!view.defaultVisible) continue;
      if (knownTabs.includes(view.key)) continue;
      if (!tabs.includes(view.key)) tabs.push(view.key);
    }
  }

  for (const view of DOCK_VIEWS) {
    if (!view.removable && !tabs.includes(view.key)) tabs.push(view.key);
  }

  return tabs;
}

export function knownDockViews(): DockViewType[] {
  return DOCK_VIEWS.map((view) => view.key);
}

/** 起動時に開くタブとして保存した値を返す。値が `tabs` にない場合は `null` を返す */
export function resolveStartupTab(
  tabs: readonly DockViewType[],
  saved: string | null | undefined,
): DockViewType | null {
  return isListed(tabs, saved) ? saved : null;
}

type DockViewSelection = {
  fromUrl?: string | null;
  startupTab?: string | null;
  lastTab?: string | null;
};

/**
 * ドックに表示するビューを返す。`tabs` にある値を、`fromUrl`、`startupTab`、`lastTab` の順に
 * 選択する。どの値も `tabs` にない場合は先頭のビューを返す。`tabs` は1件以上にする。
 */
export function resolveDockView(
  tabs: readonly DockViewType[],
  selection: DockViewSelection,
): DockViewType {
  const candidates = [selection.fromUrl, selection.startupTab, selection.lastTab];

  for (const candidate of candidates) {
    if (isListed(tabs, candidate)) return candidate;
  }

  return tabs[0];
}

/**
 * `key` が `tabs` にない場合は末尾に追加した一覧を、ある場合は削除した一覧を返す。`removable` が
 * 偽のビューは削除しない
 */
export function toggleDockTab(tabs: readonly DockViewType[], key: DockViewType): DockViewType[] {
  if (!tabs.includes(key)) return [...tabs, key];
  if (dockViewMeta(key)?.removable === false) return [...tabs];
  return tabs.filter((t) => t !== key);
}

/**
 * `key` を隣のビューと入れ替えた一覧を返す。`-1` は前、`1` は後である。隣のビューがない場合は、同じ
 * 順序の一覧を返す
 */
export function moveDockTab(
  tabs: readonly DockViewType[],
  key: DockViewType,
  direction: -1 | 1,
): DockViewType[] {
  const at = tabs.indexOf(key);
  const to = at + direction;
  if (at < 0 || to < 0 || to >= tabs.length) return [...tabs];

  const next = [...tabs];
  next[at] = next[to];
  next[to] = key;
  return next;
}
