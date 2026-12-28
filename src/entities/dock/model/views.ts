import type { DockViewType } from "@/shared/lib/router/useURLParams";

export type DockViewMeta = {
  key: DockViewType;
  label: string;
  /** 利用者がドックから除外できるかどうか */
  removable: boolean;
  /** 設定がない場合と、利用者がまだ選択していないビューの場合に、ドックに表示するかどうか */
  defaultVisible: boolean;
};

const SPECS = {
  analysis: {
    label: "検討",
    removable: false,
    defaultVisible: true,
  },
  book: {
    label: "定跡",
    removable: true,
    defaultVisible: true,
  },
  play: {
    label: "対局",
    removable: false,
    defaultVisible: true,
  },
  trend: {
    label: "推移",
    removable: true,
    defaultVisible: true,
  },
} as const satisfies Record<DockViewType, Omit<DockViewMeta, "key">>;

export const DOCK_VIEWS: readonly DockViewMeta[] = Object.keys(SPECS).map((key) => {
  const viewKey = key as DockViewType;
  return { key: viewKey, ...SPECS[viewKey] };
});

export function dockViewMeta(key: DockViewType): DockViewMeta | undefined {
  return DOCK_VIEWS.find((v) => v.key === key);
}

/** タブに表示する見出しを返す。`key` が `DOCK_VIEWS` にない場合は `key` を返す */
export function dockViewLabel(key: DockViewType): string {
  return dockViewMeta(key)?.label ?? key;
}
