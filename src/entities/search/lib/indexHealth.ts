import type { IndexUiState } from "@/entities/search/model/types";

/**
 * 索引の状態を、画面に表示する分類にした値。
 *
 * - `notRefreshed`: 最後の走査が完了しなかった。前回の索引で検索する
 * - `notRefreshedAndPartiallyIndexed`: `notRefreshed` で、索引に登録できない棋譜もある
 * - `buildFailed`: 索引を作成できなかった。検索の結果は必ず0件になる
 * - `partiallyIndexed`: 索引に登録できない棋譜がある
 * - `partiallyUnreadable`: 読み取れない場所がある
 * - `partiallyUnreadableAndIndexed`: 読み取れない場所と、索引に登録できない棋譜がある
 * - `building`: 復元、構築、更新のいずれかを実行している
 * - `notStarted`: 索引がなく、作成も実行していない
 * - `ok`: 最後の走査が完了して、全部の棋譜を索引に登録している
 */
export type IndexHealth =
  | "notRefreshed"
  | "notRefreshedAndPartiallyIndexed"
  | "buildFailed"
  | "partiallyIndexed"
  | "partiallyUnreadable"
  | "partiallyUnreadableAndIndexed"
  | "building"
  | "notStarted"
  | "ok";

/**
 * 索引の状態を1つの分類に変換する。複数に該当する場合は、実行中、走査の失敗、索引がない場合、
 * 読み取れない場所と棋譜の順に判定する。
 */
export function indexHealth(index: IndexUiState): IndexHealth {
  switch (index.state) {
    case "Restoring":
    case "Building":
    case "Updating":
      return "building";
    case "Empty":
      return index.scanFailed ? "buildFailed" : "notStarted";
    case "Ready":
      return readyHealth(index);
    default:
      return index.state satisfies never;
  }
}

function readyHealth(index: IndexUiState): IndexHealth {
  const isPartiallyIndexed = index.indexedFiles < index.totalFiles;
  if (index.scanFailed) {
    return isPartiallyIndexed ? "notRefreshedAndPartiallyIndexed" : "notRefreshed";
  }
  if (index.partiallyUnreadable) {
    return isPartiallyIndexed ? "partiallyUnreadableAndIndexed" : "partiallyUnreadable";
  }
  return isPartiallyIndexed ? "partiallyIndexed" : "ok";
}
