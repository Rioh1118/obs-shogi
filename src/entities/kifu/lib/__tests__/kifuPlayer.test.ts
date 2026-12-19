import { describe, expect, test } from "vitest";
import { ShogiBoard } from "@/shared/lib/shogi/board";
import { Color } from "@/shared/lib/shogi/values";
import type { JKFData, JKFMoveMove } from "@/entities/kifu/model/jkf";
import { doMove, KifuPlayer, undoMove } from "@/entities/kifu/lib/kifuPlayer";

const HIRATE_SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

const P76: JKFMoveMove = {
  from: { x: 7, y: 7 },
  to: { x: 7, y: 6 },
  piece: "FU",
  color: Color.Black,
};
const P34: JKFMoveMove = {
  from: { x: 3, y: 3 },
  to: { x: 3, y: 4 },
  piece: "FU",
  color: Color.White,
};
const P84: JKFMoveMove = {
  from: { x: 8, y: 3 },
  to: { x: 8, y: 4 },
  piece: "FU",
  color: Color.White,
};
const P26: JKFMoveMove = {
  from: { x: 2, y: 7 },
  to: { x: 2, y: 6 },
  piece: "FU",
  color: Color.Black,
};
const P24: JKFMoveMove = {
  from: { x: 2, y: 3 },
  to: { x: 2, y: 4 },
  piece: "FU",
  color: Color.White,
};

/**
 * 本譜 ☗７六歩 ☖３四歩 ☗２六歩。2手目に変化が2本（☖８四歩、☖２四歩）あり、
 * 1本目の変化は3手目に ☗２六歩 を持つ
 */
function kifuWithForks(): JKFData {
  return {
    header: {},
    moves: [
      {},
      { move: P76 },
      { move: P34, forks: [[{ move: P84 }, { move: P26 }], [{ move: P24, comments: ["変化2"] }]] },
      { move: P26 },
    ],
  };
}

describe("KifuPlayer", () => {
  test("本譜を進めると盤が進み、戻すと開始局面に戻る", () => {
    const player = new KifuPlayer(kifuWithForks());

    player.goto(3);
    expect(player.tesuu).toBe(3);
    expect(player.shogi.get(3, 4)).toEqual({ color: Color.White, kind: "FU" });

    player.goto(0);
    expect(player.shogi.toSFENString()).toBe(HIRATE_SFEN);
  });

  test("線の終わりより先へは進まず、届いた所で止まる", () => {
    const player = new KifuPlayer(kifuWithForks());

    player.goto(10);

    expect(player.tesuu).toBe(3);
  });

  test("変化へ入ると、その線の手で盤が進む", () => {
    const player = new KifuPlayer(kifuWithForks());

    player.goto(3, [{ te: 2, forkIndex: 0 }]);

    expect(player.getForkPointers()).toEqual([{ te: 2, forkIndex: 0 }]);
    expect(player.shogi.get(8, 4)).toEqual({ color: Color.White, kind: "FU" });
    expect(player.shogi.get(3, 4)).toBeNull();
  });

  test("別の変化へ移ると、前の変化の手を戻してから選び直す", () => {
    const player = new KifuPlayer(kifuWithForks());
    player.goto(3, [{ te: 2, forkIndex: 0 }]);

    player.goto(2, [{ te: 2, forkIndex: 1 }]);

    expect(player.getComments()).toEqual(["変化2"]);
    expect(player.shogi.get(8, 4)).toBeNull();
    expect(player.shogi.get(2, 4)).toEqual({ color: Color.White, kind: "FU" });
  });

  test("戻ると、戻った手より後ろの変化の選択を捨てる", () => {
    const player = new KifuPlayer(kifuWithForks());
    player.goto(3, [{ te: 2, forkIndex: 0 }]);

    player.goto(1);

    expect(player.getForkPointers()).toEqual([]);
    expect(player.getTesuuPointer()).toBe("1,[]");
  });

  test("無い番号の変化へは入らない", () => {
    const player = new KifuPlayer(kifuWithForks());
    player.goto(1);

    expect(player.forkAndForward(2)).toBe(false);
    expect(player.tesuu).toBe(1);
  });

  test("線に無い変化を指す位置は投げる", () => {
    const player = new KifuPlayer(kifuWithForks());

    expect(() => player.goto(2, [{ te: 2, forkIndex: -1 }])).toThrow();
  });

  test("手の読みは、開始局面と手の表記を返す", () => {
    const player = new KifuPlayer(kifuWithForks());

    expect(player.getReadableKifu(0)).toBe("開始局面");
    expect(player.getReadableKifu(2)).toBe("☖３四歩");
    expect(player.getMaxTesuu()).toBe(3);
  });
});

describe("doMove", () => {
  test("取る手は、取った駒を手番の駒台に載せる", () => {
    const board = ShogiBoard.fromSfen("4k4/9/9/9/4p4/4P4/9/9/4K4 b - 1");

    doMove(board, { from: { x: 5, y: 6 }, to: { x: 5, y: 5 }, piece: "FU", color: Color.Black });

    expect(board.toSFENString()).toBe("4k4/9/9/9/4P4/9/9/9/4K4 w P 1");
  });

  test("成る手は成駒にし、`from` の無い手は打つ", () => {
    const board = ShogiBoard.fromSfen("4k4/9/4P4/9/9/9/9/9/4K4 b g 1");

    doMove(board, {
      from: { x: 5, y: 3 },
      to: { x: 5, y: 2 },
      piece: "FU",
      color: Color.Black,
      promote: true,
    });
    doMove(board, { to: { x: 1, y: 1 }, piece: "KI", color: Color.White });

    expect(board.toSFENString()).toBe("4k3g/4+P4/9/9/9/9/9/9/4K4 b - 1");
  });
});

describe("undoMove", () => {
  test("取って成った手を戻すと、取られた駒と成る前の駒が元の升に戻る", () => {
    const sfen = "4k4/4p4/4P4/9/9/9/9/9/4K4 b - 1";
    const board = ShogiBoard.fromSfen(sfen);
    const move: JKFMoveMove = {
      from: { x: 5, y: 3 },
      to: { x: 5, y: 2 },
      piece: "FU",
      color: Color.Black,
      promote: true,
      capture: "FU",
    };

    doMove(board, move);
    undoMove(board, move);

    expect(board.toSFENString()).toBe(sfen);
  });

  test("打った手を戻すと、駒台に戻る", () => {
    const sfen = "4k4/9/9/9/9/9/9/9/4K4 b G 1";
    const board = ShogiBoard.fromSfen(sfen);
    const move: JKFMoveMove = { to: { x: 5, y: 5 }, piece: "KI", color: Color.Black };

    doMove(board, move);
    undoMove(board, move);

    expect(board.toSFENString()).toBe(sfen);
  });
});
