import type { MainLineMove } from "@/entities/game";
import { searchCommentValue, type SearchCommentValue } from "@/features/game-record";

/** 縦軸の範囲の絶対値。 */
export const EVAL_CLAMP = 2000;

/** 評価値がある1つの指し手。`side` は指した側で、`value` は先手から見た値である。 */
export type EvalPoint = {
  ply: number;
  side: "sente" | "gote";
  value: SearchCommentValue;
};

/** 本譜の評価値の系列。 */
export type EvalSeries = {
  /** 本譜の最後の手数。投了などの特殊な手を1手に数える。 */
  lastPly: number;
  /** 手数の昇順に並べた点。 */
  points: readonly EvalPoint[];
  /** 手数を添字にした指し手の表記。0番目は空の文字列である。 */
  moveTexts: readonly string[];
};

/** 本譜の指し手のコメントから評価値を読み取る。評価値を読み取れない指し手と特殊な手は、点に含めない。 */
export function evalSeriesFromMainLine(mainLine: readonly MainLineMove[]): EvalSeries {
  const points: EvalPoint[] = [];
  const moveTexts: string[] = [""];
  for (let ply = 1; ply < mainLine.length; ply++) {
    const { text, side, comments } = mainLine[ply];
    moveTexts.push(text);
    if (side === null) continue;
    const value = searchCommentValue(comments);
    if (value === null) continue;
    points.push({ ply, side, value });
  }
  return { lastPly: mainLine.length - 1, points, moveTexts };
}

/** 描画する値を返す。`EVAL_CLAMP` の範囲にして、詰みは勝つ側の端にする。 */
export function plotValue(value: SearchCommentValue): number {
  if (value.kind === "mate") return value.mater === "sente" ? EVAL_CLAMP : -EVAL_CLAMP;
  return Math.max(-EVAL_CLAMP, Math.min(EVAL_CLAMP, value.value));
}

export function formatEvalValue(value: SearchCommentValue): string {
  if (value.kind === "mate") {
    const sign = value.mater === "gote" ? "-" : "";
    return `${sign}詰${value.moves ?? ""}`;
  }
  return value.value > 0 ? `+${value.value}` : String(value.value);
}

/** 手数、指し手、評価値の1行を返す。0手目の場合は「開始局面」だけを返す。 */
export function plyLabel(ply: number, moveText: string, value: SearchCommentValue | null): string {
  if (ply === 0) return "開始局面";
  const evaluation = value === null ? "評価値なし" : `評価値 ${formatEvalValue(value)}`;
  return `${ply}手目 ${moveText} ${evaluation}`;
}
