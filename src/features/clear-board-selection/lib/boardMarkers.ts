const BOARD_SQUARE = { "data-board-square": "true" } as const;
const HAND_AREA = { "data-hand-area": "true" } as const;

const selectorOf = (marker: Record<string, string>) =>
  Object.entries(marker)
    .map(([name, value]) => `[${name}="${value}"]`)
    .join("");

/** 盤の升の要素に付ける属性。付けた要素の中を押しても、`useClearBoardSelection` は駒の選択を解除しない。 */
export const boardSquareMarker = BOARD_SQUARE;

/** 駒台の要素に付ける属性。付けた要素の中を押しても、`useClearBoardSelection` は駒の選択を解除しない。 */
export const handAreaMarker = HAND_AREA;

export const INSIDE_BOARD_SELECTOR = [BOARD_SQUARE, HAND_AREA].map(selectorOf).join(",");
