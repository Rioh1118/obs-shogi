import type { Evaluation } from "@/entities/engine/api/rust-types";

/**
 * 手番の側から見た評価値を、先手から見た値にする。
 *
 * エンジンは手番の側から見た値を返す。揃えないと、後手番の局面だけ符号が逆に読める。
 */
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
