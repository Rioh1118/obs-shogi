import { describe, expect, test } from "vitest";
import type { Evaluation } from "@/entities/engine";

import { evaluationToPercentage, formatEvaluation } from "@/widgets/analysis-pane/lib/evaluation";

const cp = (value: number): Evaluation => ({ value, kind: "Centipawn" });
const mate = (moves: number): Evaluation => ({ value: 0, kind: { MateInMoves: moves } });
const mateUnknown = (winning: boolean): Evaluation => ({
  value: 0,
  kind: { MateUnknown: winning },
});

describe("評価値の書式", () => {
  test.each([
    [cp(123), "+123"],
    [cp(0), "0"],
    [cp(-45), "-45"],
    [mate(7), "Mate+7"],
    [mate(0), "Mate+0"],
    [mate(-3), "Mate-3"],
    [mateUnknown(true), "Mate+"],
    [mateUnknown(false), "Mate-"],
  ])("%j は %s", (evaluation, text) => {
    expect(formatEvaluation(evaluation)).toBe(text);
  });

  test("評価値が無ければ ---", () => {
    expect(formatEvaluation(null)).toBe("---");
  });
});

describe("評価値バーの位置", () => {
  test.each([
    [cp(0), 50],
    [cp(1500), 75],
    [cp(-1500), 25],
    [cp(3000), 100],
    [cp(5000), 100],
    [cp(-3000), 0],
    [cp(-5000), 0],
    [mate(5), 100],
    [mate(0), 100],
    [mate(-5), 0],
    [mateUnknown(true), 100],
    [mateUnknown(false), 0],
  ])("%j は %d%%", (evaluation, percentage) => {
    expect(evaluationToPercentage(evaluation)).toBe(percentage);
  });

  test("評価値が無ければ中央", () => {
    expect(evaluationToPercentage(null)).toBe(50);
  });
});
