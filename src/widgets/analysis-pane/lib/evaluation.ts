import type { Evaluation } from "@/entities/engine";

/** 評価値を `+120`、`Mate-7` の形式の文字列に変換する。`null` の場合は `---` を返す。 */
export function formatEvaluation(e: Evaluation | null): string {
  if (!e) return "---";

  const k = e.kind;

  if (k === "Centipawn") {
    const v = e.value;
    return v > 0 ? `+${v}` : `${v}`;
  }

  if (typeof k === "object" && k) {
    if ("MateInMoves" in k) {
      const n = k.MateInMoves;
      const sign = n >= 0 ? "+" : "-";
      return `Mate${sign}${Math.abs(n)}`;
    }
    if ("MateUnknown" in k) {
      return `Mate${k.MateUnknown ? "+" : "-"}`;
    }
  }

  return `${e.value}`;
}

/**
 * 評価値バーの先手の側の割合を0から100で返す。
 *
 * `e` は先手から見た評価値である。-3000 から 3000 を線形に変換して、範囲の外は0または100にする。
 * 詰みは勝つ側の端、`null` は50にする。
 */
export function evaluationToPercentage(e: Evaluation | null): number {
  if (!e) return 50;

  const k = e.kind;

  if (k === "Centipawn") {
    const v = e.value;
    if (v <= -3000) return 0;
    if (v >= 3000) return 100;
    return ((v + 3000) / 6000) * 100;
  }

  if (typeof k === "object" && k) {
    if ("MateInMoves" in k) {
      return k.MateInMoves >= 0 ? 100 : 0;
    }
    if ("MateUnknown" in k) {
      return k.MateUnknown ? 100 : 0;
    }
  }

  return 50;
}
