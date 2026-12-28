import { describe, expect, test } from "vitest";
import { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";
import { parseKifuContentToJKF } from "@/entities/kifu/api/parse";
import { asBranchPlan, type ForkPointer } from "@/entities/kifu/model/cursor";
import { buildStreamRows } from "@/entities/game/lib/streamRows";

const KIF = `手合割：平手
   1 ７六歩(77)
   2 ３四歩(33)
   3 ２六歩(27)

変化：2手
   2 ８四歩(83)
`;

const rowsFor = (branchPlan: ForkPointer[]) => {
  return buildStreamRows(
    new KifuPlayer(parseKifuContentToJKF(KIF, "kif")),
    asBranchPlan(branchPlan),
  );
};

describe("buildStreamRows", () => {
  test("計画が無ければ本譜を並べる", () => {
    expect(rowsFor([]).map((r) => r.te)).toEqual([0, 1, 2, 3]);
  });

  test("計画どおり変化へ降りる", () => {
    expect(rowsFor([{ te: 2, forkIndex: 0 }]).map((r) => r.te)).toEqual([0, 1, 2]);
  });

  test("行が言う選択は、実際に降りた分岐だけ", () => {
    const selected = (plan: ForkPointer[]) => rowsFor(plan).map((r) => r.selectedForkIndex);

    expect(selected([{ te: 2, forkIndex: 0 }])).toEqual([null, null, 0]);

    expect(selected([{ te: 1, forkIndex: 0 }])).toEqual([null, null, null, null]);

    for (const forkIndex of [5, -1, 0.5, NaN]) {
      expect(selected([{ te: 2, forkIndex }])).toEqual([null, null, null, null]);
    }
  });

  test("選択肢は te の forks から出る", () => {
    const rows = rowsFor([]);

    expect(rows.map((r) => r.forkCount)).toEqual([0, 0, 1, 0]);
    expect(rows.find((r) => r.te === 2)?.forkTexts).toEqual(["☖８四歩"]);
  });

  test("計画が壊れていてもレンダを落とさない", () => {
    for (const forkIndex of [5, -1, 0.5, NaN]) {
      expect(() => rowsFor([{ te: 2, forkIndex }])).not.toThrow();
      expect(rowsFor([{ te: 2, forkIndex }]).map((r) => r.te)).toEqual([0, 1, 2, 3]);
    }
  });
});

describe("出さないコメントの行", () => {
  const COMMENTED = `手合割：平手
*開始局面のメモ
   1 ７六歩(77)
**対局 評価値 41
*自分のメモ
   2 ３四歩(33)
**対局 評価値 -12
`;
  const hideSearch = (line: string) => line.startsWith("*対局");

  test("通した行だけを数え、本文にする", () => {
    const rows = buildStreamRows(
      new KifuPlayer(parseKifuContentToJKF(COMMENTED, "kif")),
      asBranchPlan([]),
      hideSearch,
    );

    expect(rows.map((r) => [r.commentCount, r.comment])).toEqual([
      [1, "開始局面のメモ"],
      [1, "自分のメモ"],
      [0, ""],
    ]);
  });
});
