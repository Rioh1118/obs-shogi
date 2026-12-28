import type { IndexWarnPayload } from "@/entities/search/api/events";

/**
 * 表示する警告を、最大 `slots` 件選択する。場所のパスがある警告、場所のパスがない警告、棋譜の警告の
 * 順に並べ、それぞれの中では新しい順に並べる。
 */
export function pickWarns(warns: IndexWarnPayload[], slots: number): IndexWarnPayload[] {
  const newestFirst = warns.slice().reverse();
  const places = newestFirst.filter((w) => w.kind === "place");
  const files = newestFirst.filter((w) => w.kind !== "place");
  const named = places.filter((w) => w.path !== "");
  const unnamed = places.filter((w) => w.path === "");
  return [...named, ...unnamed, ...files].slice(0, slots);
}
