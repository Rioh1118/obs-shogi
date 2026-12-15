import { describe, expect, test } from "vitest";
import { ShogiBoard } from "../board";
import { Color } from "../values";

/** 盤の手と局面の写しは `legalMovesAgainstOxshogi.test.ts` が oxshogi と突き合わせる。ここは投げる所を見る */
describe("ShogiBoard", () => {
  test("手番でない側は打てない", () => {
    // 後手も金を持つ。持っていないから投げた、で通らないように
    const board = ShogiBoard.fromSfen("4k4/9/9/9/9/9/9/9/4K4 b Gg 1");

    expect(() => board.drop(5, 5, "KI", Color.White)).toThrow();
    expect(board.toSFENString()).toBe("4k4/9/9/9/9/9/9/9/4K4 b Gg 1");
  });

  test("盤の外の升を読むと投げる", () => {
    const board = ShogiBoard.fromInitial();

    expect(() => board.get(10, 1)).toThrow();
    expect(() => board.get(0, 5)).toThrow();
  });

  test("SFEN に綴れない駒があると、SFEN にするときに投げる", () => {
    const board = ShogiBoard.fromInitial({
      preset: "OTHER",
      data: {
        color: Color.Black,
        board: [[{ color: Color.White, kind: "XX" as never }]],
        hands: [{}, {}],
      },
    });

    expect(() => board.toSFENString()).toThrow();
  });

  test("局面の欄の欠けた升は空の升として読む", () => {
    const board = ShogiBoard.fromInitial({
      preset: "OTHER",
      data: {
        color: Color.White,
        board: [[], [{ color: Color.Black, kind: "OU" }]],
        hands: [{ FU: 2 }, {}],
      },
    });

    expect(board.toSFENString()).toBe("7K1/9/9/9/9/9/9/9/9 w 2P 1");
  });

  test("行き所の無い升へ成らずに動かすと、成らせる", () => {
    const board = ShogiBoard.fromSfen("4k4/P8/9/9/9/9/9/9/4K4 b - 1");

    board.move(9, 2, 9, 1, false);

    expect(board.get(9, 1)).toEqual({ color: Color.Black, kind: "TO" });
  });
});
