export type WorkspaceLayout = "standard" | "wide-board";

type WorkspaceLayoutMeta = {
  key: WorkspaceLayout;
  label: string;
  hint: string;
};

const SPECS = {
  standard: { label: "標準", hint: "候補手を盤の下に、駒台を盤の左右に表示します。" },
  "wide-board": {
    label: "盤を広くする",
    hint: "候補手を盤の右に、駒台を盤の上下に表示します。盤が大きくなり、1行の読み筋は短くなります。",
  },
} as const satisfies Record<WorkspaceLayout, Omit<WorkspaceLayoutMeta, "key">>;

export const WORKSPACE_LAYOUTS: readonly WorkspaceLayoutMeta[] = Object.keys(SPECS).map((key) => {
  const layoutKey = key as WorkspaceLayout;
  return { key: layoutKey, ...SPECS[layoutKey] };
});

const DEFAULT_LAYOUT: WorkspaceLayout = "standard";

/** 保存済みの設定の値を、配置に変換する。値がない場合と、定義にない値の場合は、標準の配置を返す。 */
export function resolveWorkspaceLayout(saved: string | null | undefined): WorkspaceLayout {
  return WORKSPACE_LAYOUTS.find((layout) => layout.key === saved)?.key ?? DEFAULT_LAYOUT;
}
