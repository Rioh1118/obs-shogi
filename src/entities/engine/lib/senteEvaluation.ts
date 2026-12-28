import type { Evaluation } from "@/entities/engine/api/rust-types";

/** 手番の側の評価値を、先手から見た評価値に変換する。評価値がない場合は `null` を返す */
export function toSenteEvaluation(
  evaluation: Evaluation | null | undefined,
  blackToMove: boolean,
): Evaluation | null {
  if (!evaluation) return null;
  if (blackToMove) return evaluation;

  const kind = evaluation.kind;

  if (kind === "Centipawn") {
    return { ...evaluation, value: -evaluation.value };
  }

  if (typeof kind === "object" && kind) {
    if ("MateInMoves" in kind) {
      return {
        ...evaluation,
        value: -evaluation.value,
        kind: { MateInMoves: -kind.MateInMoves },
      };
    }
    if ("MateUnknown" in kind) {
      return {
        ...evaluation,
        value: -evaluation.value,
        kind: { MateUnknown: !kind.MateUnknown },
      };
    }
  }

  return { ...evaluation, value: -evaluation.value };
}
