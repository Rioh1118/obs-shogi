import type { IndexWarnPayload } from "@/shared/api/wire.gen";

/**
 * 表示する警告を、最大 `slots` 件選択する。場所のパスがある警告、場所のパスがない警告、棋譜の警告の
 * 順に並べ、それぞれの中では新しい順に並べる。
 */
export function pickWarns(warns: IndexWarnPayload[], slots: number): IndexWarnPayload[] {
  const newestFirst = [...warns].reverse();
  const places = newestFirst.filter((w) => w.kind === "place");
  return [
    ...places.filter((w) => w.path !== ""),
    ...places.filter((w) => w.path === ""),
    ...newestFirst.filter((w) => w.kind === "file"),
  ].slice(0, slots);
}
