import type { Color, Kind } from "@/shared/lib/shogi/values";

/**
 * プレビューに表示する局面。`board[x - 1][y - 1]` が筋 `x`、段 `y` の升で、`null` は駒がないことを
 * 表す。
 */
export type PreviewData = {
  board: readonly (readonly ({ readonly kind: Kind; readonly color: Color } | null)[])[];
  hands: Readonly<Record<Color, readonly Kind[]>>;
  tesuu: number;
  turn: Color;
  nodeId: string;
};
