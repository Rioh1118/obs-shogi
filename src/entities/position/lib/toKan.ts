import { kindToKan } from "@/shared/lib/shogi/notation";
import type { Kind } from "@/shared/lib/shogi/values";

/** 駒種を漢字にする。表に無い綴りが棋譜から来たら、そのまま返す */
export function toKan(kind: Kind): string {
  return kindToKan(kind) ?? kind;
}
