import { kindToKan } from "@/shared/lib/shogi/notation";
import type { Kind } from "@/shared/lib/shogi/values";

/** 駒の種類を漢字の表記に変換する。対応する表記がない場合は `kind` を返す */
export function toKan(kind: Kind): string {
  return kindToKan(kind) ?? kind;
}
