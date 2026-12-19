import { describe, expect, test } from "vitest";
import { ShogiBoard } from "@/shared/lib/shogi/board";
import { Color } from "@/shared/lib/shogi/values";

/** 盤で指した局面は `boardAgainstOxshogi.test.ts` が oxshogi と突き合わせる。ここは投げる所を見る */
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

  test.each([
    ["駒の動きに無い升", 7, 7, 7, 5],
    ["味方の駒の升", 2, 8, 2, 7],
  ])("%sへ動かすと投げ、盤を変えない", (_, fromX, fromY, toX, toY) => {
    const board = ShogiBoard.fromInitial();
    const before = board.toSFENString();

    expect(() => board.move(fromX, fromY, toX, toY)).toThrow();
    expect(board.toSFENString()).toBe(before);
  });

  test.each([
    ["二歩になる筋", "FU", 5, 5],
    ["歩の行き所の無い段", "FU", 1, 1],
    ["桂の行き所の無い段", "KE", 2, 2],
  ] as const)("%sへ打つと投げ、盤を変えない", (_, kind, x, y) => {
    const board = ShogiBoard.fromSfen("4k4/9/9/9/9/9/4P4/9/4K4 b NP 1");
    const before = board.toSFENString();

    expect(() => board.drop(x, y, kind)).toThrow();
    expect(board.toSFENString()).toBe(before);
  });

  test("と金の筋には歩を打てる", () => {
    const board = ShogiBoard.fromSfen("4k4/9/9/9/9/9/4+P4/9/4K4 b P 1");

    board.drop(5, 5, "FU");

    expect(board.get(5, 5)).toEqual({ color: Color.Black, kind: "FU" });
  });

  test("開始局面に二歩があっても、別の筋へ打てて、その筋の歩は成らずに進める", () => {
    // 先手の歩が5六と5七にある（開いた棋譜の局面は反則を含みうる）
    const board = ShogiBoard.fromSfen("4k4/9/9/9/9/4P4/4P4/9/4K4 b P 1");

    board.drop(4, 5, "FU");
    board.move(5, 1, 6, 1);
    board.move(5, 6, 5, 5);

    expect(board.get(4, 5)).toEqual({ color: Color.Black, kind: "FU" });
    expect(board.get(5, 5)).toEqual({ color: Color.Black, kind: "FU" });
  });
});
