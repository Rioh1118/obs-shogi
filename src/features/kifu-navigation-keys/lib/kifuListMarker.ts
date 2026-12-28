const NAME = "data-kifu-list";

/** 指し手の一覧の要素に付ける属性。`focusKifuList` と、矢印キーの判定が使用する。 */
export const kifuListMarker = { [NAME]: "true" } as const;

export const KIFU_LIST_SELECTOR = `[${NAME}]`;

/** 指し手の一覧にフォーカスを移動する。一覧を表示していない場合は、何も実行しない。スクロールの位置は変更しない。 */
export function focusKifuList(): void {
  document.querySelector<HTMLElement>(KIFU_LIST_SELECTOR)?.focus({ preventScroll: true });
}
