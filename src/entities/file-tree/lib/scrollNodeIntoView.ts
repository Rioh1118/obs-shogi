/**
 * ツリーの行を指す目印の名前。行（`widgets/file-tree` の `NodeBox`）が付け、`scrollNodeIntoView` が読む。
 *
 * 綴りを2箇所に書くと、片方だけ変えても型でもレンダでも落ちない。行に付いていないと、
 * 開いた棋譜の行までツリーを開いても、行が見える位置へ流れない（例外もエラー表示も無い）。
 */
const NAME = "data-node-path";

/** 行の要素に付ける。`<div {...nodePathMarker(node.path)}>` */
export function nodePathMarker(path: string): { [NAME]: string } {
  return { [NAME]: path };
}

/**
 * そのパスの行までスクロールする。
 * 呼び出し側はフォルダの展開を dispatch した直後に呼ぶので、行が描かれるのを2フレーム待つ。
 */
export function scrollNodeIntoView(path: string) {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      // パスをセレクタの中へ書かず、値で比べる。パスは引用符も `\` も含みうるので、
      // セレクタへ書くには逃がしが要り、逃がしを間違えると黙って何も見つからない
      const el = [...document.querySelectorAll<HTMLElement>(`[${NAME}]`)].find(
        (row) => row.getAttribute(NAME) === path,
      );

      el?.scrollIntoView({ block: "nearest" });
    });
  });
}
