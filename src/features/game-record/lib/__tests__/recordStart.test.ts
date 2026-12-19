import { describe, expect, test } from "vitest";
import { ROOT_CURSOR } from "@/entities/kifu/model/cursor";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { recordStartJkf } from "@/features/game-record/lib/recordStart";

/** 仕様 `docs/spec/features/game-play.md` の「中身」と AC-P16 */

const fu = (x: number, y: number, color: 0 | 1) => ({
  from: { x, y },
  to: { x, y: color === 0 ? y - 1 : y + 1 },
  piece: "FU" as const,
  color,
});

const TIME = { now: { m: 0, s: 4 }, total: { h: 0, m: 0, s: 4 } };

/** 2手目に変化（８四歩）を持ち、4手目が投了の棋譜 */
const OPENED: JKFData = {
  header: { 先手: "研究", 棋戦: "練習" },
  moves: [
    { comments: ["開始局面のメモ"] },
    { move: fu(7, 7, 0), time: TIME, comments: ["初手"] },
    { move: fu(3, 3, 1), forks: [[{ move: fu(8, 3, 1) }, { move: fu(2, 7, 0) }]] },
    { move: fu(2, 7, 0) },
    { special: "TORYO" },
  ],
};

describe("recordStartJkf", () => {
  test("本譜の途中まで、指し手と消費時間だけを写す。コメントと分岐とヘッダの欄は写さない", () => {
    expect(recordStartJkf(OPENED, { tesuu: 2, forkPointers: [] })).toEqual({
      header: {},
      moves: [{}, { move: fu(7, 7, 0), time: TIME }, { move: fu(3, 3, 1) }],
    });
  });

  test("変化の上なら、いま選んでいる手順を本譜として写す", () => {
    const copied = recordStartJkf(OPENED, { tesuu: 3, forkPointers: [{ te: 2, forkIndex: 0 }] });
    expect(copied.moves).toEqual([
      {},
      { move: fu(7, 7, 0), time: TIME },
      { move: fu(8, 3, 1) },
      { move: fu(2, 7, 0) },
    ]);
  });

  test("0手目なら手を写さない", () => {
    expect(recordStartJkf(OPENED, ROOT_CURSOR).moves).toEqual([{}]);
  });

  test("終局の手の上でも、特殊な手は写さない", () => {
    expect(recordStartJkf(OPENED, { tesuu: 4, forkPointers: [] }).moves).toHaveLength(4);
  });

  test("開始局面と、ヘッダの手合割の欄は元のまま", () => {
    const handicap: JKFData = {
      header: { 手合割: "詰将棋", 先手: "研究" },
      initial: { preset: "KA" },
      moves: [{}],
    };
    expect(recordStartJkf(handicap, ROOT_CURSOR)).toEqual({
      header: { 手合割: "詰将棋" },
      initial: { preset: "KA" },
      moves: [{}],
    });
  });

  test("元の棋譜を書き換えない", () => {
    const before = structuredClone(OPENED);
    const copied = recordStartJkf(OPENED, { tesuu: 1, forkPointers: [] });
    copied.moves[1].time!.now.s = 59;
    expect(OPENED).toEqual(before);
  });

  test("着けない局面を指されたら投げる", () => {
    expect(() =>
      recordStartJkf(OPENED, { tesuu: 2, forkPointers: [{ te: 2, forkIndex: 5 }] }),
    ).toThrow();
  });
});
