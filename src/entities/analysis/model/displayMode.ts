export type AnalysisDisplayMode = "rows" | "table";

type DisplayModeMeta = {
  key: AnalysisDisplayMode;
  label: string;
  hint: string;
};

const SPECS = {
  table: { label: "表", hint: "評価値と読み筋が列で揃う" },
  rows: { label: "行", hint: "1手1行で詰める" },
} as const satisfies Record<AnalysisDisplayMode, Omit<DisplayModeMeta, "key">>;

export const ANALYSIS_DISPLAY_MODES: readonly DisplayModeMeta[] = Object.keys(SPECS).map((key) => {
  const modeKey = key as AnalysisDisplayMode;
  return { key: modeKey, ...SPECS[modeKey] };
});

const DEFAULT_MODE: AnalysisDisplayMode = "table";

/**
 * 保存済みの設定の値を、表示モードに変換する。値がない場合と、定義にない値の場合は、既定の
 * 表示モードを返す
 */
export function resolveAnalysisDisplayMode(saved: string | null | undefined): AnalysisDisplayMode {
  const found = ANALYSIS_DISPLAY_MODES.find((m) => m.key === saved);
  return found ? found.key : DEFAULT_MODE;
}
