const NAME = "data-node-path";

/** `scrollNodeIntoView` が行の要素を検索するための属性を返す。ファイルツリーの行の要素に指定する */
export function nodePathMarker(path: string): { [NAME]: string } {
  return { [NAME]: path };
}

/**
 * `path` の行が表示される位置までスクロールする。行がレンダーされるまで、2フレーム待機する。
 * 行がない場合は何も実行しない
 */
export function scrollNodeIntoView(path: string) {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const el = [...document.querySelectorAll<HTMLElement>(`[${NAME}]`)].find(
        (row) => row.getAttribute(NAME) === path,
      );

      el?.scrollIntoView({ block: "nearest" });
    });
  });
}
