import { parseCommaSeparatedTags } from "@/shared/lib/tags";

import type { GameInfo } from "@/entities/kifu-headers/model/types";

const DATE_HEAD = /^(\d{4})[/\-年](\d{1,2})[/\-月](\d{1,2})/;

function firstOf(fields: readonly [string, string][], ...keys: string[]): string | null {
  for (const key of keys) {
    const hit = fields.find(([k, v]) => k === key && v !== "");
    if (hit) return hit[1];
  }
  return null;
}

function dateOf(raw: string | null): string | null {
  if (raw === null) return null;
  const m = DATE_HEAD.exec(raw.trim());
  if (!m) return null;
  return `${m[1]}/${m[2].padStart(2, "0")}/${m[3].padStart(2, "0")}`;
}

/**
 * {@link HeaderRead} の `fields` から、対局の情報を作成する。
 *
 * - `sente` と `gote` は、`先手` と `後手` がない場合に、`下手` と `上手` から取得する
 * - `date` は `開始日時` から取得し、ない場合に `対局日` から取得する
 * - `openings` は `戦型` と、名前が `*` で始まり `戦型` を含む項目から取得する
 */
export function gameInfoOf(fields: readonly [string, string][]): GameInfo {
  const openings = fields
    .filter(([k, v]) => v !== "" && (k === "戦型" || (k.startsWith("*") && k.includes("戦型"))))
    .map(([, v]) => v);

  return {
    sente: firstOf(fields, "先手", "下手"),
    gote: firstOf(fields, "後手", "上手"),
    event: firstOf(fields, "棋戦"),
    date: dateOf(firstOf(fields, "開始日時", "対局日")),
    openings: [...new Set(openings)],
    timeLimit: firstOf(fields, "持ち時間"),
    site: firstOf(fields, "場所"),
    tags: parseCommaSeparatedTags(firstOf(fields, "tags") ?? ""),
  };
}
