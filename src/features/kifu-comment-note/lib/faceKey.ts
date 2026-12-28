import type { CursorPath } from "@/entities/kifu/model/cursor";

/** コメントを編集する対象を識別するキーを返す。棋譜は、名前を変更しても変わらない `boardSeq` で識別する。 */
export function faceKey(cursor: CursorPath, boardSeq: number): string {
  const path = (cursor.forkPointers ?? []).map((p) => `${p.te}:${p.forkIndex}`).join("|");
  return `${boardSeq}__${cursor.tesuu}__${path}`;
}
