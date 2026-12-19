import { describe, expect, test } from "vitest";
import { completeJkfMoves, type LooseJkf } from "@/entities/kifu/lib/completeJkfMoves";

const at = (x: number, y: number) => ({ x, y });

/** 角換わりの出だし。4手目は「同銀」で、行き先を書かない */
function minimal(): LooseJkf {
  return {
    moves: [
      {},
      { move: { from: at(7, 7), to: at(7, 6) }, time: { now: { m: 0, s: 5 } } },
      { move: { from: at(3, 3), to: at(3, 4) }, time: { now: { m: 0, s: 7 } } },
      { move: { from: at(8, 8), to: at(2, 2), promote: true }, time: { now: { m: 1, s: 0 } } },
      { move: { from: at(3, 1), same: true }, time: { now: { m: 0, s: 3 } } },
      { move: { to: at(5, 5), piece: "KA" } },
    ],
  };
}

describe("completeJkfMoves", () => {
  test("手番と盤の手の駒を、指し進めた局面から埋める", () => {
    const moves = completeJkfMoves(minimal()).moves.map((m) => m.move);

    expect(moves.map((m) => m?.color)).toEqual([undefined, 0, 1, 0, 1, 0]);
    expect(moves.map((m) => m?.piece)).toEqual([undefined, "FU", "FU", "KA", "GI", "KA"]);
  });

  test("「同」だけの手は、直前の手の行き先に指す", () => {
    expect(completeJkfMoves(minimal()).moves[4].move?.to).toEqual(at(2, 2));
  });

  test("消費時間の合計を、手番ごとに足して埋める", () => {
    const totals = completeJkfMoves(minimal()).moves.map((m) => m.time?.total);

    expect(totals.slice(1, 5)).toEqual([
      { h: 0, m: 0, s: 5 },
      { h: 0, m: 0, s: 7 },
      { h: 0, m: 1, s: 5 },
      { h: 0, m: 0, s: 10 },
    ]);
  });

  test("書いてある欄は書き換えない", () => {
    const jkf = minimal();
    jkf.moves[1].move = { ...jkf.moves[1].move, color: 1, piece: "HI" };
    jkf.moves[1].time = { now: { m: 0, s: 5 }, total: { h: 2, m: 0, s: 0 } };

    const first = completeJkfMoves(jkf).moves[1];

    expect(first.move).toMatchObject({ color: 1, piece: "HI" });
    expect(first.time?.total).toEqual({ h: 2, m: 0, s: 0 });
  });

  test("変化は、その手を指す前の局面から埋める", () => {
    const jkf = minimal();
    jkf.moves[3].forks = [
      [
        { move: { from: at(2, 7), to: at(2, 6) } },
        { move: { from: at(4, 1), same: false, to: at(3, 2) } },
      ],
    ];

    const [first, second] = completeJkfMoves(jkf).moves[3].forks?.[0] ?? [];

    expect(first.move).toMatchObject({ color: 0, piece: "FU" });
    expect(second.move).toMatchObject({ color: 1, piece: "KI" });
  });

  test("変化を埋めても、本譜の局面と消費時間は動かない", () => {
    const jkf = minimal();
    jkf.moves[3].forks = [
      [{ move: { from: at(8, 8), to: at(7, 7) }, time: { now: { m: 9, s: 0 } } }],
    ];

    const moves = completeJkfMoves(jkf).moves;

    expect(moves[3].time?.total).toEqual({ h: 0, m: 1, s: 5 });
    expect(moves[4].move).toMatchObject({ color: 1, piece: "GI", to: at(2, 2) });
  });

  test("盤で指せない手に当たったら、その線の残りは埋めない", () => {
    const jkf = minimal();
    jkf.moves[2].move = { from: at(5, 5), to: at(5, 4) };

    const moves = completeJkfMoves(jkf).moves;

    expect(moves[2].move?.piece).toBeUndefined();
    expect(moves[3].move?.color).toBeUndefined();
  });

  test("持っていない駒を打つ手に当たっても、その線の残りは埋めない", () => {
    const jkf = minimal();
    jkf.moves[2].move = { to: at(5, 5), piece: "HI" };

    expect(completeJkfMoves(jkf).moves[3].move?.color).toBeUndefined();
  });

  test("渡した棋譜は書き換えない", () => {
    const jkf = minimal();
    completeJkfMoves(jkf);

    expect(jkf).toEqual(minimal());
  });
});
