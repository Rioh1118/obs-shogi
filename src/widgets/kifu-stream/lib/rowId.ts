/** 行の要素の `id` 属性の値。スクロールとフォーカスの処理は、この値で行を検索する。 */
export const kifuRowId = (te: number) => `kifu-row-${te}`;

/** 分岐メニューの要素の `id` 属性の値。行の分岐のボタンが `aria-controls` で参照する。 */
export const kifuForkMenuId = (te: number) => `kifu-fork-menu-${te}`;
