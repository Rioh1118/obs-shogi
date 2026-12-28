import { describe, expect, test } from "vitest";
import { parseKifuContentToJKF } from "@/entities/kifu/api/parse";
import {
  asBranchPlan,
  cursorKey,
  makeKifuCursor,
  normalizeForkPointers,
  plannedCursorFrom,
  type ForkPointer,
} from "@/entities/kifu/model/cursor";
import { createKifuView } from "@/entities/game";
import { resolveForkSelection } from "@/widgets/kifu-stream/lib/cursorSelection";

const KIF = `手合割：平手
   1 ７六歩(77)
   2 ３四歩(33)
   3 ２六歩(27)

変化：2手
   2 ８四歩(83)
`;

const rowsFor = (branchPlan: ForkPointer[]) =>
  createKifuView(parseKifuContentToJKF(KIF, "kif")).streamRows(asBranchPlan(branchPlan));

const plannedCursor = (tesuu: number, branchPlan: ForkPointer[]) => {
  const traced = normalizeForkPointers(branchPlan, tesuu);
  const cursor = makeKifuCursor(tesuu, traced, cursorKey({ tesuu, forkPointers: traced }));
  const planned = plannedCursorFrom(cursor, asBranchPlan(branchPlan));
  if (!planned) throw new Error("plannedCursorFrom returned null for a non-null cursor");
  return planned;
};

describe("resolveForkSelection", () => {
  describe("カーソルより先の te（計画にだけ選択がある）", () => {
    const plan = [{ te: 10, forkIndex: 0 }];

    test("「本譜」を押したら本譜のカーソルになる", () => {
      const r = resolveForkSelection(plannedCursor(5, plan), 10, null);

      expect(r.kind).toBe("applyCursor");
      if (r.kind !== "applyCursor") return;
      expect(r.cursor.tesuu).toBe(10);
      expect(r.cursor.forkPointers.some((p) => p.te === 10)).toBe(false);
    });

    test("選択済みの変化をもう一度押したら移動だけ", () => {
      expect(resolveForkSelection(plannedCursor(5, plan), 10, 0)).toEqual({
        kind: "goToIndex",
        te: 10,
      });
    });

    test("別の変化を押したらその変化のカーソルになる", () => {
      const r = resolveForkSelection(plannedCursor(5, plan), 10, 1);

      expect(r.kind).toBe("applyCursor");
      if (r.kind !== "applyCursor") return;
      expect(r.cursor.forkPointers).toContainEqual({ te: 10, forkIndex: 1 });
    });

    test("計画を落とした値を比較先にすると「本譜」だけが変化へ落ちる", () => {
      const dropped = plannedCursor(5, normalizeForkPointers(plan, 5));

      expect(dropped.forkPointers).toEqual([]);
      expect(resolveForkSelection(dropped, 10, null)).toEqual({ kind: "goToIndex", te: 10 });
      expect(resolveForkSelection(dropped, 10, 0).kind).toBe("applyCursor");
    });
  });

  describe("カーソル以下の te（辿った変化と計画が一致する範囲）", () => {
    const plan = [{ te: 2, forkIndex: 0 }];

    test("選択済みの変化をもう一度押したら移動だけ", () => {
      expect(resolveForkSelection(plannedCursor(5, plan), 2, 0)).toEqual({
        kind: "goToIndex",
        te: 2,
      });
    });

    test("「本譜」を押したら te の選択が落ちる", () => {
      const r = resolveForkSelection(plannedCursor(5, plan), 2, null);

      expect(r.kind).toBe("applyCursor");
      if (r.kind !== "applyCursor") return;
      expect(r.cursor.tesuu).toBe(2);
      expect(r.cursor.forkPointers.some((p) => p.te === 2)).toBe(false);
    });
  });

  test("行のチェックと食い違う計画は、押せる選択肢のどれとも一致しない", () => {
    const plan = [{ te: 2, forkIndex: 9 }];
    const row = rowsFor(plan).find((r) => r.te === 2);
    if (!row) throw new Error("te=2 の行が無い");

    expect(row.selectedForkIndex).toBeNull();

    const options = [null, ...Array.from({ length: row.forkCount }, (_, i) => i)];
    for (const forkIndex of options) {
      expect(resolveForkSelection(plannedCursor(0, plan), 2, forkIndex).kind).toBe("applyCursor");
    }
  });

  test("計画がまったく無ければ「本譜」は移動だけ", () => {
    expect(resolveForkSelection(plannedCursor(0, []), 3, null)).toEqual({
      kind: "goToIndex",
      te: 3,
    });
  });

  describe("戻り値のどこを落とし、どこを持ち越すか", () => {
    test("押した te より先の計画は戻り値から落ちる", () => {
      const r = resolveForkSelection(
        plannedCursor(5, [
          { te: 10, forkIndex: 0 },
          { te: 15, forkIndex: 2 },
        ]),
        10,
        null,
      );

      expect(r.kind).toBe("applyCursor");
      if (r.kind !== "applyCursor") return;
      expect(r.cursor.forkPointers.some((p) => p.te === 15)).toBe(false);
    });

    test("押した te より手前の壊れた計画は持ち越す", () => {
      for (const forkIndex of [7, -1, 0.5, NaN]) {
        const plan = [
          { te: 3, forkIndex },
          { te: 10, forkIndex: 0 },
        ];
        const r = resolveForkSelection(plannedCursor(2, plan), 10, null);

        expect(r.kind).toBe("applyCursor");
        if (r.kind !== "applyCursor") continue;
        expect(r.cursor.forkPointers).toContainEqual({ te: 3, forkIndex });
      }
    });
  });
});
