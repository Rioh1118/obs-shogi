import { describe, expect, test } from "vitest";
import { toSenteEvaluation } from "@/entities/engine/lib/senteEvaluation";
import type { Evaluation } from "@/shared/api/wire.gen";

const cp = (value: number): Evaluation => ({ value, kind: "Centipawn" });

describe("先手視点へ揃える", () => {
  test("先手番はそのまま", () => {
    expect(toSenteEvaluation(cp(80), true)).toEqual(cp(80));
  });

  test.each<[Evaluation, Evaluation]>([
    [cp(80), cp(-80)],
    [
      { value: 30, kind: { MateInMoves: 5 } },
      { value: -30, kind: { MateInMoves: -5 } },
    ],
    [
      { value: 30, kind: { MateUnknown: true } },
      { value: -30, kind: { MateUnknown: false } },
    ],
  ])("後手番は符号を返す（%j）", (from, to) => {
    expect(toSenteEvaluation(from, false)).toEqual(to);
  });

  test("評価値が無ければ、無いまま", () => {
    expect(toSenteEvaluation(null, false)).toBeNull();
  });
});
