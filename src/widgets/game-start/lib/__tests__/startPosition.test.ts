import { describe, expect, test } from "vitest";
import { ROOT_CURSOR } from "@/entities/kifu/model/cursor";
import type { JKFData, JKFMove } from "@/entities/kifu/model/jkf";
import { stateFromSfen } from "@/entities/position/lib/positionDraft";
import {
  currentPositionText,
  startFromCurrent,
  startFromHandicap,
  startProblemMessage,
} from "@/widgets/game-start/lib/startPosition";

/** 仕様 `docs/spec/features/game-play.md` の「開始局面」と「断り」、AC-P2・AC-P9 */

const HIRATE_SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

const fu = (x: number, y: number, color: 0 | 1) => ({
  from: { x, y },
  to: { x, y: color === 0 ? y - 1 : y + 1 },
  piece: "FU" as const,
  color,
});

/** 2手目に変化（８四歩）を持ち、4手目が投了の棋譜 */
const OPENED: JKFData = {
  header: {},
  moves: [
    {},
    { move: fu(7, 7, 0) },
    { move: fu(3, 3, 1), forks: [[{ move: fu(8, 3, 1) }, { move: fu(2, 7, 0) }]] },
    { move: fu(2, 7, 0) },
    { special: "TORYO" },
  ],
};

/** 平手から両方の玉を上下させる手を `plies` 手並べた棋譜 */
function kingShuffle(plies: number): JKFData {
  const steps = [
    { from: { x: 5, y: 9 }, to: { x: 5, y: 8 }, color: 0 },
    { from: { x: 5, y: 1 }, to: { x: 5, y: 2 }, color: 1 },
    { from: { x: 5, y: 8 }, to: { x: 5, y: 9 }, color: 0 },
    { from: { x: 5, y: 2 }, to: { x: 5, y: 1 }, color: 1 },
  ] as const;
  const moves: JKFMove[] = [{}];
  for (let ply = 0; ply < plies; ply++) {
    const step = steps[ply % steps.length];
    moves.push({ move: { ...step, piece: "OU" } });
  }
  return { header: {}, moves };
}

describe("startFromCurrent", () => {
  test("変化の上なら、いま選んでいる手順を initialMoves にし、棋譜の開始局面の SFEN と同じ棋譜・カーソルを書き手へ渡す", () => {
    const cursor = { tesuu: 3, forkPointers: [{ te: 2, forkIndex: 0 }] };
    const result = startFromCurrent(OPENED, cursor);
    expect(result).toEqual({
      ok: true,
      start: {
        startSfen: HIRATE_SFEN,
        initialMoves: ["7g7f", "8c8d", "2g2f"],
        startsFrom: { jkf: OPENED, cursor },
      },
    });
  });

  test("0手目なら手は無い", () => {
    const result = startFromCurrent(OPENED, ROOT_CURSOR);
    expect(result.ok && result.start.initialMoves).toEqual([]);
  });

  test("終局の手の上なら、その手を理由にして断る", () => {
    const result = startFromCurrent(OPENED, { tesuu: 4, forkPointers: [] });
    expect(result).toEqual({ ok: false, problem: { kind: "ended", reason: "投了" } });
  });

  test("詰みの局面なら断る", () => {
    const data = stateFromSfen("4k4/4G4/4P4/9/9/9/9/9/4K4 w - 1");
    expect(data).not.toBeNull();
    const mated: JKFData = { header: {}, initial: { preset: "OTHER", data: data! }, moves: [{}] };
    expect(startFromCurrent(mated, ROOT_CURSOR)).toEqual({
      ok: false,
      problem: { kind: "ended", reason: "詰み" },
    });
  });

  test("千日手の成立した局面なら断る", () => {
    expect(startFromCurrent(kingShuffle(12), { tesuu: 12, forkPointers: [] })).toEqual({
      ok: false,
      problem: { kind: "ended", reason: "千日手" },
    });
    expect(startFromCurrent(kingShuffle(11), { tesuu: 11, forkPointers: [] }).ok).toBe(true);
  });

  test("棋譜の開始局面からの手数が最大手数（1000）に届いていれば、終局より先に手数で断る", () => {
    expect(startFromCurrent(kingShuffle(1000), { tesuu: 1000, forkPointers: [] })).toEqual({
      ok: false,
      problem: { kind: "maxMoves", plies: 1000, maxMoves: 1000 },
    });
  });

  test("実在しない変化へは着けないので断る", () => {
    const result = startFromCurrent(OPENED, { tesuu: 3, forkPointers: [{ te: 2, forkIndex: 5 }] });
    expect(result).toEqual({ ok: false, problem: { kind: "unreadable" } });
  });
});

describe("startFromHandicap", () => {
  test("平手は SFEN で渡し、手の無い棋譜と開始局面のカーソルを書き手へ渡す", () => {
    const start = startFromHandicap("HIRATE");
    expect(start.startSfen).toBe(HIRATE_SFEN);
    expect(start.initialMoves).toEqual([]);
    expect(start.startsFrom.cursor).toEqual(ROOT_CURSOR);
    expect(start.startsFrom.jkf.initial).toEqual({ preset: "HIRATE" });
  });

  test("駒落ちは上手（後手）の駒を落とし、上手から指す", () => {
    expect(startFromHandicap("KY").startSfen).toBe(
      "lnsgkgsn1/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1",
    );
  });
});

describe("currentPositionText", () => {
  test("ファイル名・手数・直前の手・手番・写す手数を言う", () => {
    expect(currentPositionText(OPENED, { tesuu: 2, forkPointers: [] }, "研究.kif")).toBe(
      "研究.kif の2手目（☖３四歩の後）。先手番。初手からの2手を新しい棋譜へ写します",
    );
  });

  test("0手目は「開始局面」と書き、写す手の文を出さない", () => {
    expect(currentPositionText(OPENED, ROOT_CURSOR, "研究.kif")).toBe(
      "研究.kif の開始局面。先手番。",
    );
  });
});

describe("startProblemMessage", () => {
  test("終局の文は理由を括弧に入れる（AC-P9）", () => {
    expect(startProblemMessage({ kind: "ended", reason: "詰み" })).toBe(
      "この局面は終局しています（詰み）。ほかの局面に移るか、開始局面で「手合割」を選択してください",
    );
  });
});
