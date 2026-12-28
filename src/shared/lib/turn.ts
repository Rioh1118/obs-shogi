import { Color } from "@/shared/lib/shogi/values";

/** 画面に表示する先手の記号。棋譜のファイルでは `SENTE_KIF_MARK` を使用する */
export const SENTE_GLYPH = "☗";
export const GOTE_GLYPH = "☖";

export type TurnGlyph = typeof SENTE_GLYPH | typeof GOTE_GLYPH;

/** ShogiGUI の形式の読み筋のコメントで使用する、先手の記号 */
export const SENTE_KIF_MARK = "▲";
export const GOTE_KIF_MARK = "△";

export function turnGlyph(color: Color): TurnGlyph {
  return color === Color.Black ? SENTE_GLYPH : GOTE_GLYPH;
}

export const SENTE_LABEL = `${SENTE_GLYPH}先手`;
export const GOTE_LABEL = `${GOTE_GLYPH}後手`;

export function turnLabel(color: Color): string {
  return color === Color.Black ? SENTE_LABEL : GOTE_LABEL;
}

export function turnSide(color: Color): "先手" | "後手" {
  return color === Color.Black ? "先手" : "後手";
}

export function turnText(color: Color): "先手番" | "後手番" {
  return color === Color.Black ? "先手番" : "後手番";
}

export function turnBadgeText(color: Color): string {
  return `${turnGlyph(color)} ${turnText(color)}`;
}
