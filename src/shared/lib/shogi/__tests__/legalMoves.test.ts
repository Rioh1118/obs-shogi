import { describe, expect, test } from "vitest";

import { legalDropsOf, legalMovesFrom } from "@/shared/lib/shogi/legalMoves";
import { Color } from "@/shared/lib/shogi/values";

/** 行き先を `"xy"` の綴りにし、並びを揃える */
function destinations(moves: { to: { x: number; y: number } }[]): string[] {
  return moves.map(({ to }) => `${to.x}${to.y}`).sort();
}

function promotionTo(moves: ReturnType<typeof legalMovesFrom>, x: number, y: number): string {
  const found = moves.find(({ to }) => to.x === x && to.y === y);
  if (!found) throw new Error(`${x}${y} へは指せない`);
  return found.promotion;
}

describe("legalMovesFrom", () => {
  test("敵陣に入る手は成るか選べ、敵陣の外どうしの手は成れない", () => {
    // 先手銀3四。3三・2三・4三は敵陣、2五・4五は敵陣の外
    const moves = legalMovesFrom("4k4/9/9/6S2/9/9/9/9/4K4 b - 1", { x: 3, y: 4 });

    expect(destinations(moves)).toEqual(["23", "25", "33", "43", "45"]);
    expect(promotionTo(moves, 3, 3)).toBe("optional");
    expect(promotionTo(moves, 2, 5)).toBe("never");
  });

  test("行き所が無くなる手は成るしかない", () => {
    const moves = legalMovesFrom("4k4/7P1/9/9/9/9/9/9/4K4 b - 1", { x: 2, y: 2 });

    expect(moves).toEqual([{ from: { x: 2, y: 2 }, to: { x: 2, y: 1 }, promotion: "forced" }]);
  });

  test("自玉が取られる形になる手を出さない", () => {
    // 先手銀5八は、後手飛5一の筋で先手玉5九を守っている。筋を外れる斜めには動けない
    const moves = legalMovesFrom("4r4/9/9/9/9/9/9/4S4/4K4 b - 1", { x: 5, y: 8 });

    expect(destinations(moves)).toEqual(["57"]);
  });

  test("手番でない側の駒と空の升は空", () => {
    const sfen = "4k4/9/9/9/9/9/9/9/4K4 b - 1";

    expect(legalMovesFrom(sfen, { x: 5, y: 1 })).toEqual([]);
    expect(legalMovesFrom(sfen, { x: 1, y: 1 })).toEqual([]);
  });
});

/** `piece`（SFEN の1字。小文字は後手）だけを (`x`, `y`) に置き、その駒の側を手番にした局面 */
function loneMover(piece: string, x: number, y: number): string {
  const rows = Array.from({ length: 9 }, () => "9");
  rows[y - 1] = `${9 - x > 0 ? 9 - x : ""}${piece}${x - 1 > 0 ? x - 1 : ""}`;
  const turn = piece.replace("+", "") === piece.replace("+", "").toUpperCase() ? "b" : "w";
  return `${rows.join("/")} ${turn} - 1`;
}

describe("成れるか（後手は段の向きが逆）", () => {
  test.each([
    ["先手の歩が敵陣へ入る", "P", 4, 3, "optional"],
    ["先手の歩が敵陣の手前で止まる", "P", 5, 4, "never"],
    ["先手の銀が敵陣から出る", "S", 3, 4, "optional"],
    ["後手の歩が敵陣へ入る", "p", 6, 7, "optional"],
    ["後手の歩が敵陣の手前で止まる", "p", 5, 6, "never"],
    ["後手の銀が敵陣から出る", "s", 7, 6, "optional"],
    ["金は成れない", "G", 4, 3, "never"],
    ["と金は成れない", "+P", 4, 3, "never"],
    ["先手の歩が1段目へ", "P", 2, 1, "forced"],
    ["先手の桂が2段目へ", "N", 4, 2, "forced"],
    ["先手の桂が3段目へ", "N", 5, 3, "optional"],
    ["後手の歩が9段目へ", "p", 8, 9, "forced"],
    ["後手の香が9段目へ", "l", 7, 9, "forced"],
    ["後手の桂が8段目へ", "n", 6, 8, "forced"],
    ["後手の桂が7段目へ", "n", 5, 7, "optional"],
  ] as const)("%s", (_name, piece, fromY, toY, expected) => {
    // 桂は斜めに跳び、銀は真後ろへ動けないので、その2つだけ隣の筋へ動かす
    const toX = /[NS]$/i.test(piece) ? 4 : 5;
    const moves = legalMovesFrom(loneMover(piece, 5, fromY), { x: 5, y: fromY });

    expect(promotionTo(moves, toX, toY)).toBe(expected);
  });
});

describe("legalDropsOf", () => {
  test("打つ手は成れず、手番と駒の種類を持つ", () => {
    const drops = legalDropsOf("4k4/9/9/9/9/9/9/9/4K4 b G 1", Color.Black, "KI");

    expect(drops).toHaveLength(79);
    expect(drops[0]).toMatchObject({ color: Color.Black, kind: "KI", promotion: "never" });
  });

  test("二歩になる筋と、行き所の無い段には打てない", () => {
    // 先手の歩が5七にある
    const drops = legalDropsOf("4k4/9/9/9/9/9/4P4/9/4K4 b P 1", Color.Black, "FU");

    expect(drops.some(({ to }) => to.x === 5)).toBe(false);
    expect(drops.some(({ to }) => to.y === 1)).toBe(false);
  });

  test("桂は最終2段に打てない", () => {
    const drops = legalDropsOf("4k4/9/9/9/9/9/9/9/4K4 b N 1", Color.Black, "KE");

    expect(drops.some(({ to }) => to.y <= 2)).toBe(false);
    expect(drops.some(({ to }) => to.y === 3)).toBe(true);
  });

  test("打ち歩詰めを出さない", () => {
    // 後手玉9一。9二への歩打ちは金8三が支え、逃げ道の8一は角6三、8二は金が塞ぐ
    const drops = legalDropsOf("k8/9/1G1B5/9/9/9/9/9/4K4 b P 1", Color.Black, "FU");

    expect(drops.some(({ to }) => to.x === 9 && to.y === 2)).toBe(false);
    expect(drops.some(({ to }) => to.x === 9 && to.y === 3)).toBe(true);
  });

  test("後手の持ち駒を打てる", () => {
    const drops = legalDropsOf("7k1/9/9/9/9/9/9/9/1K7 w s 1", Color.White, "GI");

    expect(drops.map(({ to }) => to)).toContainEqual({ x: 5, y: 5 });
    expect(drops.map(({ to }) => to)).not.toContainEqual({ x: 2, y: 1 });
  });

  test("後手の打ち歩詰めも出さない", () => {
    // 先手玉1九。1八への歩打ちは金2七が支え、逃げ道の2九は角4七、2八は金が塞ぐ
    const drops = legalDropsOf("4k4/9/9/9/9/9/5b1g1/9/8K w p 1", Color.White, "FU");

    expect(drops.some(({ to }) => to.x === 1 && to.y === 8)).toBe(false);
    expect(drops.some(({ to }) => to.x === 1 && to.y === 7)).toBe(true);
  });

  test("相手の歩の筋と、と金の筋には歩を打てる", () => {
    // 5筋に後手の歩、4筋に先手のと金がある
    const drops = legalDropsOf("4k4/9/4p4/9/9/9/9/5+P3/4K4 b P 1", Color.Black, "FU");

    expect(drops.map(({ to }) => to)).toContainEqual({ x: 5, y: 5 });
    expect(drops.map(({ to }) => to)).toContainEqual({ x: 4, y: 5 });
  });

  test("王手されているときは、王手を防ぐ升にだけ打てる", () => {
    // 後手飛5一が先手玉5五に王手。間の5二〜5四だけに打てる
    const drops = legalDropsOf("k3r4/9/9/9/4K4/9/9/9/9 b G 1", Color.Black, "KI");

    expect(destinations(drops)).toEqual(["52", "53", "54"]);
  });

  test("詰まない歩打ちの王手は打てる", () => {
    // 後手玉5一。5二に歩を打つと王手だが、玉で取れる
    const drops = legalDropsOf("4k4/9/9/9/9/9/9/9/4K4 b P 1", Color.Black, "FU");

    expect(drops.map(({ to }) => to)).toContainEqual({ x: 5, y: 2 });
  });

  test.each(["OU", "TO", "RY"] as const)("%s は打てない", (kind) => {
    expect(legalDropsOf("4k4/9/9/9/9/9/9/9/4K4 b G 1", Color.Black, kind)).toEqual([]);
  });

  test("手番でない側の駒台は空", () => {
    // 両方の駒台に金がある。手番の先手の金を、後手の駒として返さない
    expect(legalDropsOf("4k4/9/9/9/9/9/9/9/4K4 b Gg 1", Color.White, "KI")).toEqual([]);
  });
});
