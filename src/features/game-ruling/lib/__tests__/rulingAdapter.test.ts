import { describe, expect, test, vi } from "vitest";
import { Record as ShogiRecord } from "oxshogi";
import type { GameRules } from "@/entities/game";
import { createRulingAdapter } from "@/features/game-ruling/lib/rulingAdapter";

const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

const RULES: GameRules = { jishogiRule: "general27", maxMoves: 0 };

const KING_SHUFFLE = "4k4/9/9/9/9/9/9/9/4K4 b - 1";
const CYCLE = ["5i4i", "5a4a", "4i5i", "4a5a"];

describe("裁定器", () => {
  test("終わっていなければ「続く」", () => {
    const ruling = createRulingAdapter(RULES);

    expect(ruling.judge({ startSfen: HIRATE, usiMoves: ["7g7f"] })).toEqual({ kind: "continue" });
  });

  test("最大手数は引き分け。**勝者を付けない**", () => {
    const ruling = createRulingAdapter({ jishogiRule: "none", maxMoves: 2 });

    expect(ruling.judge({ startSfen: HIRATE, usiMoves: ["7g7f", "3c3d"] })).toEqual({
      kind: "over",
      ending: "maxMoves",
      winner: null,
      detail: "最大手数",
    });
  });

  test("詰みと手詰まりは説明で分ける", () => {
    expect(
      createRulingAdapter(RULES).judge({
        startSfen: "4k4/9/3GP4/9/9/9/9/9/4K4 b - 1",
        usiMoves: ["6c5b"],
      }),
    ).toEqual({ kind: "over", ending: "checkmate", winner: "black", detail: "詰み" });

    expect(
      createRulingAdapter(RULES).judge({
        startSfen: "k8/2G6/9/1S7/9/9/9/9/4K4 b - 1",
        usiMoves: ["8d8c"],
      }),
    ).toEqual({ kind: "over", ending: "stalemate", winner: "black", detail: "手詰まり" });
  });

  test("トライは、Rust へ「トライルール」と渡す", () => {
    const ruling = createRulingAdapter({ jishogiRule: "try", maxMoves: 0 });

    expect(ruling.judge({ startSfen: "k8/4K4/9/9/9/9/9/9/9 b - 1", usiMoves: ["5b5a"] })).toEqual({
      kind: "over",
      ending: "tryRule",
      winner: "black",
      detail: "トライルール",
    });
  });

  test("千日手は引き分け", () => {
    const ruling = createRulingAdapter(RULES);
    const usiMoves = Array.from({ length: 16 }, (_, i) => CYCLE[i % CYCLE.length]);

    expect(ruling.judge({ startSfen: KING_SHUFFLE, usiMoves })).toEqual({
      kind: "over",
      ending: "repetitionDraw",
      winner: null,
      detail: "千日手",
    });
  });

  test("開始局面を読めなければ終局させる", () => {
    const ruling = createRulingAdapter(RULES);

    expect(ruling.judge({ startSfen: "こわれた sfen", usiMoves: [] })).toEqual({
      kind: "over",
      ending: "unplayable",
      winner: null,
      detail: "開始局面を読めないため終局にしました",
    });
  });

  test("指せない手があれば、何手目かを残して終局にする", () => {
    const ruling = createRulingAdapter(RULES);

    expect(ruling.judge({ startSfen: HIRATE, usiMoves: ["7g7f", "9i9z"] })).toEqual({
      kind: "over",
      ending: "unplayable",
      winner: null,
      detail: "2手目（9i9z）を指せないため終局にしました",
    });
  });

  test("落ちた後でも、新しい対局を正しく裁定する", () => {
    const ruling = createRulingAdapter(RULES);

    ruling.judge({ startSfen: HIRATE, usiMoves: ["9i9z"] });

    expect(ruling.judge({ startSfen: HIRATE, usiMoves: ["7g7f"] })).toEqual({ kind: "continue" });
  });

  test("毎手の裁定が、棋譜を開始局面から組み直さない", () => {
    const ruling = createRulingAdapter(RULES);
    const plies = 60;

    let appends = 0;
    const original = ShogiRecord.prototype.append;
    const spy = vi.spyOn(ShogiRecord.prototype, "append").mockImplementation(function (
      this: ShogiRecord,
      ...args: Parameters<typeof original>
    ) {
      appends++;
      return original.apply(this, args);
    });

    try {
      const usiMoves: string[] = [];
      for (let ply = 0; ply < plies; ply++) {
        usiMoves.push(CYCLE[ply % CYCLE.length]);
        ruling.judge({ startSfen: KING_SHUFFLE, usiMoves: [...usiMoves] });
      }
    } finally {
      spy.mockRestore();
    }

    expect(appends).toBeLessThanOrEqual(plies * 2);
    expect(appends).toBeGreaterThanOrEqual(plies);
  });
});
