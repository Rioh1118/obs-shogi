import type { IndexWarnPayload } from "@/shared/api/wire.gen";

const WARNS_KEPT = 200;
const PLACES_KEPT = 20;

/**
 * 警告を末尾に追加した配列を返す。同じ警告がある場合は、末尾に移動する。
 *
 * 件数が上限を超える場合は、古い警告から除く。場所の警告は、棋譜の警告の数に関係なく、
 * 新しい順に `PLACES_KEPT` 件まで残す。
 */
export function appendWarn(warns: IndexWarnPayload[], added: IndexWarnPayload): IndexWarnPayload[] {
  const grown = [...warns.filter((w) => !isSameWarn(w, added)), added];
  if (grown.length <= WARNS_KEPT) return grown;

  const places = grown.filter((w) => w.kind === "place").slice(-PLACES_KEPT);
  const files = grown.filter((w) => w.kind === "file").slice(places.length - WARNS_KEPT);
  const kept = new Set([...places, ...files]);
  return grown.filter((w) => kept.has(w));
}

function isSameWarn(a: IndexWarnPayload, b: IndexWarnPayload): boolean {
  return a.kind === b.kind && a.path === b.path && a.message === b.message;
}
