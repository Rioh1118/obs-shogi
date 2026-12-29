import type { KifuView, StreamRow } from "@/entities/game";
import {
  branchLabel,
  forkIndexOrNull,
  type BranchIndex,
  type DeleteQuery,
} from "@/entities/kifu/model/branch";

/** 削除する手順。 */
export type BranchDeletion = {
  query: DeleteQuery;
  /** 「本譜」または「変化N」。 */
  label: string;
  /** 削除する手順の最初の指し手。読み取れない場合は空の文字列である。 */
  firstMove: string;
  /** 削除する手数。数えられない場合は `null` である。 */
  moveCount: number | null;
};

function countMoves(kifu: KifuView, query: DeleteQuery): number | null {
  try {
    return kifu.movesToDelete(query);
  } catch {
    return null;
  }
}

/** `row` の手数で分かれる `target` の手順を、削除の対象にする。 */
export function branchDeletionAt(
  kifu: KifuView,
  row: StreamRow,
  target: BranchIndex,
): BranchDeletion {
  const query = { te: row.te, forkPointers: row.branchForkPointers, target };
  const forkIndex = forkIndexOrNull(target);
  return {
    query,
    label: branchLabel(forkIndex ?? undefined),
    firstMove: (forkIndex === null ? row.mainText : row.forkTexts[forkIndex]) ?? "",
    moveCount: countMoves(kifu, query),
  };
}

export function deletionTitle({ query, label }: BranchDeletion): string {
  return `${query.te}手目の${label}を削除しますか？`;
}

export function deletionWarning({ label, firstMove, moveCount }: BranchDeletion): string {
  const what = firstMove ? `${firstMove} から先` : label;
  const size = moveCount === null ? "手数は数えられませんでした" : `${moveCount}手`;
  return `${what}（${size}）が削除されます。この操作は取り消せません。棋譜ファイルもすぐ書き換わります。`;
}
