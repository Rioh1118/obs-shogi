import { parseCommaSeparatedTags } from "@/shared/lib/tags";

import type { GameInfo } from "@/entities/kifu-headers/model/types";

/** 日付の頭。`2024/08/31 10:00:00`・`2024-08-31`・`2024年8月31日` を受ける */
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
 * ヘッダの欄から対局の情報を組む。
 *
 * 駒落ちの棋譜は `先手` / `後手` の代わりに `下手` / `上手` を書く。どちらも無ければ `null`。
 * 対局日は `開始日時` を先に見る。取り込みの道具の多くはこちらしか書かない。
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
