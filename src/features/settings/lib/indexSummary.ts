import type { IndexUiState } from "@/entities/search";

const count = (n: number) => `${n.toLocaleString()}件`;

/** 局面検索で検索できる棋譜の件数と、反映を待っている棋譜の件数を示す文を返す。 */
export function indexSummary({
  totalFiles,
  indexedFiles,
  dirtyCount,
  scanFailed,
}: Pick<IndexUiState, "totalFiles" | "indexedFiles" | "dirtyCount" | "scanFailed">): string {
  const searchable =
    indexedFiles >= totalFiles
      ? `${count(totalFiles)}の棋譜の全部を検索できます。`
      : `${count(totalFiles)}の棋譜のうち、${count(indexedFiles)}を検索できます。`;
  if (scanFailed) return `${searchable}反映を待っている棋譜の件数は、確認できていません。`;
  return dirtyCount === 0
    ? `${searchable}反映を待っている棋譜はありません。`
    : `${searchable}${count(dirtyCount)}の棋譜が、反映を待っています。`;
}
