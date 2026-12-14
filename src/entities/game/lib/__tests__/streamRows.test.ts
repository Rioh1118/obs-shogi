import { describe, expect, test } from "vitest";
import { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";
import { parseKifuContentToJKF } from "@/entities/kifu/api/parse";
import {
  ROOT_CURSOR,
  asBranchPlan,
  plannedCursorFrom,
  type ForkPointer,
} from "@/entities/kifu/model/cursor";
import { buildStreamRowsFromCursor } from "../streamRows";

/** 本譜3手。te=2 に変化が1本。 */
const KIF = `手合割：平手
   1 ７六歩(77)
   2 ３四歩(33)
   3 ２六歩(27)

変化：2手
   2 ８四歩(83)
`;

const rowsFor = (branchPlan: ForkPointer[]) => {
  const cursor = plannedCursorFrom(ROOT_CURSOR, asBranchPlan(branchPlan));
  return buildStreamRowsFromCursor(new KifuPlayer(parseKifuContentToJKF(KIF, "kif")), cursor);
};

describe("buildStreamRowsFromCursor", () => {
  test("計画が無ければ本譜を並べる", () => {
    expect(rowsFor([]).map((r) => r.te)).toEqual([0, 1, 2, 3]);
  });

  test("計画どおり変化へ降りる", () => {
    // 変化は1手なので、降りると本譜より1行短い。
    expect(rowsFor([{ te: 2, forkIndex: 0 }]).map((r) => r.te)).toEqual([0, 1, 2]);
  });

  test("行が言う選択は、実際に降りた分岐だけ", () => {
    // 計画をそのまま載せると、本譜を歩いている行が変化を選んでいると言う。
    // バッジとメニューの ✓ が食い違い、branchIndexFromRow が使えない値を投げる。
    const selected = (plan: ForkPointer[]) => rowsFor(plan).map((r) => r.selectedForkIndex);

    expect(selected([{ te: 2, forkIndex: 0 }])).toEqual([null, null, 0]);

    // 変化を持たない手数。forkAndForward は forks が無ければ false を返す。
    expect(selected([{ te: 1, forkIndex: 0 }])).toEqual([null, null, null, null]);

    for (const forkIndex of [5, -1, 0.5, NaN]) {
      expect(selected([{ te: 2, forkIndex }])).toEqual([null, null, null, null]);
    }
  });

  test("選択肢は te の forks から出る", () => {
    // resolveForkSelection が「食い違う計画値は押せない」で済ませられるのは、
    // メニューの選択肢が forkAndForward と同じ forks から作られているから。
    // ここがずれると、範囲外の計画値が選択肢の内側に入って一致してしまう。
    const rows = rowsFor([]);

    expect(rows.map((r) => r.forkCount)).toEqual([0, 0, 1, 0]);
    expect(rows.find((r) => r.te === 2)?.forkTexts).toEqual(["☖８四歩"]);
  });

  test("計画が壊れていてもレンダを落とさない", () => {
    // forkAndForward は forks.length 以上なら false を返すが、負や非整数は
    // forks[-1] を掴んで TypeError になる。ここはレンダ中に呼ばれるので、
    // 落ちると棋譜ペインごと消える。
    for (const forkIndex of [5, -1, 0.5, NaN]) {
      expect(() => rowsFor([{ te: 2, forkIndex }])).not.toThrow();
      expect(rowsFor([{ te: 2, forkIndex }]).map((r) => r.te)).toEqual([0, 1, 2, 3]);
    }
  });
});

describe("出さないコメントの行", () => {
  // KIF のコメントの行は頭の `*` を1つ外して読む。ShogiGUI の書式は `**対局` と書いて `*対局` が残る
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
    const rows = buildStreamRowsFromCursor(
      new KifuPlayer(parseKifuContentToJKF(COMMENTED, "kif")),
      plannedCursorFrom(ROOT_CURSOR, asBranchPlan([])),
      hideSearch,
    );

    expect(rows.map((r) => [r.commentCount, r.comment])).toEqual([
      [1, "開始局面のメモ"],
      [1, "自分のメモ"],
      [0, ""],
    ]);
  });
});
