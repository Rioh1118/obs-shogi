import type { CatalogState } from "@/features/file-search/model/useKifuCatalog";

type LoadState = Pick<CatalogState, "pending" | "failed" | "loadError">;

/** 見出しと説明 */
export type Message = { title: string; body: string };

/** 件数が不足している理由を返す。不足していない場合は `null` を返す。 */
export function catalogNote({ pending, failed, loadError }: LoadState): string | null {
  if (loadError) {
    return "棋譜の情報を取得できませんでした。ファイル名とフォルダだけで検索しています。開き直すと、もう一度読み込みます。";
  }
  if (pending > 0) {
    return `あと ${pending.toLocaleString()}局の情報を読み込んでいます。件数が増える場合があります。`;
  }
  if (failed > 0) {
    return `${failed.toLocaleString()}局の情報を読み取れませんでした。この棋譜は、ファイル名とフォルダだけで検索します。`;
  }
  return null;
}

/** 結果が0件の場合に、一覧の位置に表示する文を返す。 */
export function emptyMessage(
  query: string,
  { pending, loadError, treeMissing }: Pick<CatalogState, "pending" | "loadError" | "treeMissing">,
): Message {
  if (treeMissing) {
    return {
      title: "ワークスペースの棋譜を読み込んでいません",
      body: "読み込みが終わった後に、もう一度開いてください。",
    };
  }
  const words = query.trim();
  if (words === "") {
    return {
      title: "語を入力すると、棋譜を検索します",
      body: "空白で区切ると、すべての語を含む棋譜を検索します。",
    };
  }
  if (pending > 0 && !loadError) {
    return {
      title: `「${words}」に一致する棋譜は、まだ見つかっていません`,
      body: "棋譜の情報の読み込みが終わると、見つかる場合があります。",
    };
  }
  return {
    title: `「${words}」に一致する棋譜はありません`,
    body: "語を減らすか、別の語を入力してください。",
  };
}

/** 件数の文を返す。語を入力していない場合は、検索する棋譜の全部の件数を返す。 */
export function countTextOf(
  query: string,
  catalogSize: number,
  total: number,
  shown: number,
): string {
  if (query.trim() === "") return `全 ${catalogSize.toLocaleString()}件`;
  if (total > shown) return `上位 ${shown}件 / 全 ${total.toLocaleString()}件`;
  return `${total.toLocaleString()}件`;
}
