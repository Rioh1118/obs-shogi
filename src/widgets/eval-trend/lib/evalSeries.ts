import type { JKFData } from "@/entities/kifu/model/jkf";
import { readableMove } from "@/entities/kifu/lib/readableMove";
import { searchCommentValue, type SearchCommentValue } from "@/features/game-record";

/** 縦軸の端。これを超える値と詰みは端に描く（`docs/spec/features/eval-view.md` の「縦軸」） */
export const EVAL_CLAMP = 2000;

/** 値のある1手。どちらの線に載るかは、その手を指した側で決まる */
export type EvalPoint = {
  ply: number;
  side: "sente" | "gote";
  value: SearchCommentValue;
};

/** 棋譜の本譜を、グラフに描く形にしたもの */
export type EvalSeries = {
  /** 本譜の最後の手数。投了などの終局の語も1手に数える（盤がそこへ移れるため） */
  lastPly: number;
  /** 手数の順に並ぶ */
  points: readonly EvalPoint[];
  /** 手数ごとの手の名前。添字が手数で、0 は使わない */
  moveTexts: readonly string[];
};

/**
 * 本譜の手ごとに、コメントの評価値を読む。分岐は読まない。
 *
 * **正規化を通した棋譜を渡すこと**（盤の再生器が持つ `kifu`）。手番の色と手の名前は正規化が埋める
 * （`readableMove` の doc）。指し手の無い要素（投了など）には点を作らない。
 */
export function evalSeriesFromJkf(jkf: JKFData): EvalSeries {
  const points: EvalPoint[] = [];
  const moveTexts: string[] = [""];
  for (let ply = 1; ply < jkf.moves.length; ply++) {
    const mf = jkf.moves[ply];
    moveTexts.push(readableMove(mf));
    if (mf.move === undefined) continue;
    const value = searchCommentValue(mf.comments ?? []);
    if (value === null) continue;
    points.push({ ply, side: mf.move.color === 0 ? "sente" : "gote", value });
  }
  return { lastPly: jkf.moves.length - 1, points, moveTexts };
}

/** 縦軸に描く値。±{@link EVAL_CLAMP} で丸め、詰みは詰ます側の端 */
export function plotValue(value: SearchCommentValue): number {
  if (value.kind === "mate") return value.mater === "sente" ? EVAL_CLAMP : -EVAL_CLAMP;
  return Math.max(-EVAL_CLAMP, Math.min(EVAL_CLAMP, value.value));
}

/** 丸める前の値を文字にする。正の値に `+` を付け、詰みは棋譜の書き方のまま */
export function formatEvalValue(value: SearchCommentValue): string {
  if (value.kind === "mate") {
    const sign = value.mater === "gote" ? "-" : "";
    return `${sign}詰${value.moves ?? ""}`;
  }
  return value.value > 0 ? `+${value.value}` : String(value.value);
}

/** 下の1行と吹き出しの文。0手目は「開始局面」だけ */
export function plyLabel(ply: number, moveText: string, value: SearchCommentValue | null): string {
  if (ply === 0) return "開始局面";
  const evaluation = value === null ? "評価値なし" : `評価値 ${formatEvalValue(value)}`;
  return `${ply}手目 ${moveText} ${evaluation}`;
}
