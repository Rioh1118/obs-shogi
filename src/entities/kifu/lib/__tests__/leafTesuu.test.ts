import { describe, expect, test } from "vitest";
import type { JKFData, JKFMove } from "@/entities/kifu/model/jkf";
import {
  ROOT_CURSOR,
  asBranchPlan,
  plannedCursorFrom,
  type ForkPointer,
} from "@/entities/kifu/model/cursor";
import { computeLeafTesuu } from "@/entities/kifu/lib/leafTesuu";
import { withRealMoves } from "@/entities/kifu/lib/__tests__/fixtures";

const mv = (tag: string, forks?: JKFMove[][]): JKFMove =>
  forks ? { comments: [tag], forks } : { comments: [tag] };

const planFrom = (branchPlan: ForkPointer[]) =>
  plannedCursorFrom(ROOT_CURSOR, asBranchPlan(branchPlan));

function kifu(): JKFData {
  return {
    header: {},
    moves: withRealMoves([mv("root"), mv("t1"), mv("t2", [[mv("f2")]]), mv("t3")]),
  };
}

describe("computeLeafTesuu", () => {
  test("計画が無ければ本譜の末尾", () => {
    expect(computeLeafTesuu(kifu(), null)).toBe(3);
  });

  test("計画どおり変化へ降りた先の末尾", () => {
    const cursor = planFrom([{ te: 2, forkIndex: 0 }]);
    expect(computeLeafTesuu(kifu(), cursor)).toBe(2);
  });

  test("線の末尾より先に計画が残っていても throw しない", () => {
    const cursor = planFrom([{ te: 4, forkIndex: 0 }]);
    expect(() => computeLeafTesuu(kifu(), cursor)).not.toThrow();
    expect(computeLeafTesuu(kifu(), cursor)).toBe(3);
  });

  test("計画が指す変化が実在しなければ捨てて線を進む", () => {
    for (const forkIndex of [5, -1, 0.5, NaN]) {
      const cursor = planFrom([{ te: 2, forkIndex }]);
      expect(computeLeafTesuu(kifu(), cursor)).toBe(3);
    }
  });

  test("上限ちょうどの手数は通り、超えると throw する", () => {
    const line = (n: number): JKFData => ({
      header: {},
      moves: withRealMoves(Array.from({ length: n + 1 }, (_, i) => mv(String(i)))),
    });
    expect(computeLeafTesuu(line(10000), null)).toBe(10000);
    expect(() => computeLeafTesuu(line(10001), null)).toThrow(/overflows/);
  });
});
