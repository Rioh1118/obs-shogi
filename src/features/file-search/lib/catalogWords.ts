import type { CatalogState } from "@/features/file-search/model/useKifuCatalog";

type LoadState = Pick<CatalogState, "pending" | "failed" | "loadError">;

/** 棋譜の情報を読み込めなかったことの文を返す。表示する文がない場合は `null` を返す。 */
export function loadFailureText({ pending, failed, loadError }: LoadState): string | null {
  if (loadError) {
    return "棋譜の情報を読み込めませんでした。名前とフォルダ名では検索できます。開き直すと、もう一度読み込みます。";
  }
  if (pending > 0 || failed === 0) return null;
  return `情報を読み込めなかった棋譜が ${failed.toLocaleString()}局あります。名前とフォルダ名では検索できます。`;
}

/** 結果が0件の場合の文を返す。 */
export function noHitText(query: string, { pending, failed, loadError }: LoadState): string {
  if (query.trim() === "") {
    return "対局者・棋戦・対局日・戦型・タグ・フォルダ名・ファイル名を入力すると、当たる棋譜を出します。空白で区切ると、全部に当たる棋譜だけを出します。";
  }
  if (pending > 0) {
    return "当たる棋譜がありません。棋譜の情報を読み込んでいる途中なので、いまは名前とフォルダ名だけで検索しています。";
  }
  if (failed > 0 || loadError) {
    return "当たる棋譜がありません。情報を読み込めなかった棋譜は、名前とフォルダ名だけで検索しています。";
  }
  return "当たる棋譜がありません。語を減らすか、別の語で検索してください。";
}

export function hitCountText(total: number, shown: number): string {
  if (total > shown) return `上位 ${shown}件 / 全 ${total.toLocaleString()}件`;
  return `${total.toLocaleString()}件`;
}
