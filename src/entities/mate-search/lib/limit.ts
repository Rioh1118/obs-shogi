/**
 * 設定で選択できる、詰み探索の上限時間。`key` は設定に保存する値で、`ms` の `null` は
 * 上限がないことを表す。
 */
export const MATE_SEARCH_LIMITS = [
  { key: "10", label: "10秒", ms: 10_000 },
  { key: "30", label: "30秒", ms: 30_000 },
  { key: "60", label: "60秒", ms: 60_000 },
  { key: "infinite", label: "無制限", ms: null },
] as const;

export type MateSearchLimit = (typeof MATE_SEARCH_LIMITS)[number];

const DEFAULT_LIMIT: MateSearchLimit = MATE_SEARCH_LIMITS[1];

/**
 * 設定に保存した値から、上限時間を取得する。値がない場合と、{@link MATE_SEARCH_LIMITS} にない値の
 * 場合は、30秒を返す。
 */
export function resolveMateSearchLimit(key: string | null | undefined): MateSearchLimit {
  return MATE_SEARCH_LIMITS.find((limit) => limit.key === key) ?? DEFAULT_LIMIT;
}
