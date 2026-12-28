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

export type KeybindingSearch =
  { kind: "text"; text: string } | { kind: "key"; recorded: RecordedKeys };

export type VisibleKeybindings = {
  groups: ScopeGroup[];
  fixed: FixedRow[];
  empty: string | null;
};

function queryOf(search: KeybindingSearch): KeybindingQuery | null {
  if (search.kind === "text") return search;
  const { recorded } = search;
  if (recorded.kind === "keys") return { kind: "key", sequence: recorded.sequence };
  if (recorded.kind !== "refused") return { kind: "text", text: "" };
  return null;
}

/**
 * 検索と「変更した割り当てだけ」の条件に一致する行を返す。
 *
 * 一致する行がない場合だけ、`empty` に画面に表示する文を設定する。固定のキーの行は、`changedOnly` の場合は返さない。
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
