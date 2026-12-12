import {
  commandRowMatches,
  fixedRowMatches,
  noMatchText,
  type FixedRow,
  type KeybindingQuery,
  type RecordedKeys,
  type ScopeGroup,
} from "@/entities/keybinding";
import type { Platform } from "@/shared/lib/platform";

/** 検索の欄に入っているもの。打った文字か、「キーで検索」で押したキー */
export type KeybindingSearch =
  { kind: "text"; text: string } | { kind: "key"; recorded: RecordedKeys };

export type VisibleKeybindings = {
  groups: ScopeGroup[];
  fixed: FixedRow[];
  /** 当たる行が無いときに一覧の所に出す文。当たれば `null` */
  empty: string | null;
};

function queryOf(search: KeybindingSearch): KeybindingQuery | null {
  if (search.kind === "text") return search;
  const { recorded } = search;
  if (recorded.kind === "keys") return { kind: "key", sequence: recorded.sequence };
  // 修飾キーを1回だけ押した・まだ何も押していない間は、絞らない
  if (recorded.kind !== "refused") return { kind: "text", text: "" };
  return null;
}

/**
 * 検索の欄と「変更したものだけ」で一覧を絞る（仕様の「設定の画面」の「タブ」）。
 * 見出しは、下に残る行があるときだけ残す。「変更したものだけ」では固定のキーの行は残らない（変えられないので）
 */
export function visibleKeybindings(
  groups: readonly ScopeGroup[],
  fixed: readonly FixedRow[],
  search: KeybindingSearch,
  changedOnly: boolean,
  platform: Platform,
): VisibleKeybindings {
  const query = queryOf(search);
  const shownGroups = groups
    .map((group) => ({
      ...group,
      rows: group.rows.filter(
        (row) =>
          (!changedOnly || row.changed) &&
          query !== null &&
          commandRowMatches(row, group.name, query, platform),
      ),
    }))
    .filter((group) => group.rows.length > 0);
  const shownFixed =
    changedOnly || query === null ? [] : fixed.filter((row) => fixedRowMatches(row, query));
  const empty =
    shownGroups.length === 0 && shownFixed.length === 0
      ? noMatchText(search.kind === "key" ? search.recorded : null, platform)
      : null;
  return { groups: shownGroups, fixed: shownFixed, empty };
}
