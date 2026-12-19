import { describe, expect, test } from "vitest";

import { Ok } from "@/shared/lib/result";
import {
  createOutcomeJudge,
  judgeGameOutcome,
  type GameOutcome,
  type GameOutcomeFailure,
  type GameProgress,
} from "@/entities/game/lib/gameOutcome";
import { DEFAULT_GAME_RULES, type GameRules } from "@/entities/game/lib/gameRules";

/** 上限を見ない設定。最大手数だけを見たいテストは個別に `maxMoves` を入れる */
const NO_LIMIT: GameRules = { jishogiRule: "none", maxMoves: 0 };

const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

/** 先手金6三を5二へ寄せると頭金。歩5三がその金を支える */
const BEFORE_CHECKMATE = "4k4/9/3GP4/9/9/9/9/9/4K4 b - 1";

/**
 * 先手銀8四を8三へ上がると、後手玉9一の行き先（9二・8一・8二）が
 * 銀8三と金7二で全て塞がる。**どちらも9一には利いていない**ので王手にはならない
 */
const BEFORE_STALEMATE = "k8/2G6/9/1S7/9/9/9/9/4K4 b - 1";

/** 玉が2枚だけ。4手で元の局面に戻る */
const TWO_KINGS = "4k4/9/9/9/9/9/9/9/4K4 b - 1";
const KING_SHUFFLE = ["5i4i", "5a4a", "4i5i", "4a5a"];

/** 先手飛9三。9一と9二を往復すると、先手の手が毎回王手になる */
const ROOK_AND_KING = "8k/9/R8/9/9/9/9/9/4K4 b - 1";
const PERPETUAL_CHECK_CYCLE = ["1a1b", "9a9b", "1b1a", "9b9a"];
/** 同じ往復でも、飛が9三へ戻る形では先手の手の半分が王手にならない */
const HALF_CHECK_CYCLE = ["9c9a", "1a1b", "9a9c", "1b1a"];

/** 先手玉5二。5一へ上がるとトライが成立する */
const BEFORE_TRY = "9/4K4/9/9/9/9/9/9/k8 b - 1";
/** **先手玉が最初から5一に居る。** 歩を突いてもトライではない */
const KING_ALREADY_ON_TRY_SQUARE = "4K4/9/9/9/9/9/4P4/9/k8 b - 1";

function judge(progress: GameProgress, rules: GameRules = NO_LIMIT): GameOutcome | null {
  const result = judgeGameOutcome(progress, rules);
  if (!result.success) throw new Error(`判定できなかった: ${JSON.stringify(result.error)}`);
  return result.data;
}

function repeat<T>(items: T[], times: number): T[] {
  return Array.from({ length: times }, () => items).flat();
}

describe("judgeGameOutcome", () => {
  test("平手初期局面はまだ終わっていない", () => {
    expect(judge({ startSfen: HIRATE, usiMoves: [] })).toBeNull();
  });

  test("詰み", () => {
    expect(judge({ startSfen: BEFORE_CHECKMATE, usiMoves: ["6c5b"] })).toEqual({
      kind: "checkmate",
      winner: "black",
    });
  });

  test("合法手が無く王手でもなければ手詰まり", () => {
    expect(judge({ startSfen: BEFORE_STALEMATE, usiMoves: ["8d8c"] })).toEqual({
      kind: "stalemate",
      winner: "black",
    });
  });

  describe("千日手", () => {
    test("同一局面が4回で千日手", () => {
      expect(judge({ startSfen: TWO_KINGS, usiMoves: repeat(KING_SHUFFLE, 3) })).toEqual({
        kind: "repetitionDraw",
        winner: null,
      });
    });

    test("同一局面が3回では終わらない", () => {
      expect(judge({ startSfen: TWO_KINGS, usiMoves: repeat(KING_SHUFFLE, 2) })).toBeNull();
    });

    test("連続王手なら、王手を続けた側の負け", () => {
      expect(
        judge({
          startSfen: ROOK_AND_KING,
          usiMoves: ["9c9a", ...repeat(PERPETUAL_CHECK_CYCLE, 3)],
        }),
      ).toEqual({ kind: "perpetualCheck", winner: "white" });
    });

    test("王手が途切れていれば引き分け", () => {
      expect(judge({ startSfen: ROOK_AND_KING, usiMoves: repeat(HALF_CHECK_CYCLE, 3) })).toEqual({
        kind: "repetitionDraw",
        winner: null,
      });
    });

    test("最大手数より先に立つ", () => {
      expect(
        judge(
          { startSfen: TWO_KINGS, usiMoves: repeat(KING_SHUFFLE, 3) },
          { jishogiRule: "none", maxMoves: 12 },
        ),
      ).toEqual({ kind: "repetitionDraw", winner: null });
    });
  });

  describe("トライルール", () => {
    test("設定が try なら、玉が相手玉の初期位置に着いた時点で勝ち", () => {
      expect(
        judge({ startSfen: BEFORE_TRY, usiMoves: ["5b5a"] }, { jishogiRule: "try", maxMoves: 0 }),
      ).toEqual({ kind: "tryRule", winner: "black" });
    });

    test("後手玉が5九に着けば後手の勝ち", () => {
      expect(
        judge(
          { startSfen: "4K4/9/9/9/9/9/9/4k4/9 w - 1", usiMoves: ["5h5i"] },
          { jishogiRule: "try", maxMoves: 0 },
        ),
      ).toEqual({ kind: "tryRule", winner: "white" });
    });

    test("設定が try でなければ同じ局面でも終わらない", () => {
      expect(
        judge(
          { startSfen: BEFORE_TRY, usiMoves: ["5b5a"] },
          { jishogiRule: "general27", maxMoves: 0 },
        ),
      ).toBeNull();
    });

    test("玉が既にその地点に居るだけでは成立しない", () => {
      expect(
        judge(
          { startSfen: KING_ALREADY_ON_TRY_SQUARE, usiMoves: ["5g5f"] },
          { jishogiRule: "try", maxMoves: 0 },
        ),
      ).toBeNull();
    });

    test("1手も指していない局面では成立しない", () => {
      expect(
        judge(
          { startSfen: KING_ALREADY_ON_TRY_SQUARE, usiMoves: [] },
          { jishogiRule: "try", maxMoves: 0 },
        ),
      ).toBeNull();
    });

    test("玉以外がその地点へ着いても成立しない", () => {
      // 先手が金を持ち、5一へ打つ。着地点はトライの地点だが玉ではない
      expect(
        judge(
          { startSfen: "9/9/9/9/9/9/9/9/4K3k b G 1", usiMoves: ["G*5a"] },
          { jishogiRule: "try", maxMoves: 0 },
        ),
      ).toBeNull();
    });
  });

  describe("最大手数", () => {
    test("達したら引き分け", () => {
      expect(
        judge(
          { startSfen: TWO_KINGS, usiMoves: KING_SHUFFLE.slice(0, 2) },
          { jishogiRule: "none", maxMoves: 2 },
        ),
      ).toEqual({ kind: "maxMoves", winner: null });
    });

    test("届いていなければ終わらない", () => {
      expect(
        judge(
          { startSfen: TWO_KINGS, usiMoves: KING_SHUFFLE.slice(0, 2) },
          { jishogiRule: "none", maxMoves: 3 },
        ),
      ).toBeNull();
    });

    test.each([[0], [-1], [Number.NaN], [Number.POSITIVE_INFINITY], [2 ** 32]])(
      "%p は上限なしとして扱う",
      (maxMoves) => {
        expect(
          judge(
            { startSfen: TWO_KINGS, usiMoves: KING_SHUFFLE.slice(0, 2) },
            { jishogiRule: "none", maxMoves },
          ),
        ).toBeNull();
      },
    );

    test("小数の上限は、その値に届いた手で引き分け", () => {
      const rules: GameRules = { jishogiRule: "none", maxMoves: 1.5 };
      expect(judge({ startSfen: TWO_KINGS, usiMoves: KING_SHUFFLE.slice(0, 1) }, rules)).toBeNull();
      expect(judge({ startSfen: TWO_KINGS, usiMoves: KING_SHUFFLE.slice(0, 2) }, rules)).toEqual({
        kind: "maxMoves",
        winner: null,
      });
    });

    test("詰みの方が先に立つ", () => {
      expect(
        judge(
          { startSfen: BEFORE_CHECKMATE, usiMoves: ["6c5b"] },
          { ...DEFAULT_GAME_RULES, maxMoves: 1 },
        ),
      ).toEqual({ kind: "checkmate", winner: "black" });
    });
  });

  describe("局面を組み立てられないとき", () => {
    test("棋譜の開始局面の SFEN が読めない", () => {
      const error: GameOutcomeFailure = { code: "unplayable_start_sfen", startSfen: "startpos" };
      expect(judgeGameOutcome({ startSfen: "startpos", usiMoves: [] }, NO_LIMIT)).toEqual({
        success: false,
        error,
      });
    });

    test("指せない手が混ざっている。何手目と、その直前の局面を返す", () => {
      const error: GameOutcomeFailure = {
        code: "unplayable_move",
        usiMove: "9i8i",
        ply: 2,
        sfen: "4k4/9/9/9/9/9/9/9/5K3 w - 1",
      };
      expect(
        judgeGameOutcome({ startSfen: TWO_KINGS, usiMoves: ["5i4i", "9i8i"] }, NO_LIMIT),
      ).toEqual({ success: false, error });
    });

    test("綴りは読めるが指せない手でも、直前の局面を返す", () => {
      // 玉が2マス動く手。駒はあるので `createMoveByUSI` は通り、合法手の検査で落ちる
      const result = judgeGameOutcome({ startSfen: TWO_KINGS, usiMoves: ["5i3i"] }, NO_LIMIT);
      expect(result).toEqual({
        success: false,
        error: { code: "unplayable_move", usiMove: "5i3i", ply: 1, sfen: TWO_KINGS },
      });
    });

    // 綴りの分岐を1つずつ通す。どれか1つでも弾かれると、その手を指した対局が
    // 「裁定できない」として終わり、勝敗が消える
    test.each([
      ["駒打ち", "9/9/9/9/9/9/9/9/4K3k b G 1", "G*5b"],
      ["成り", "9/4p4/4P4/9/9/9/9/9/4K3k b - 1", "5c5b+"],
      ["成らず", "9/4p4/4P4/9/9/9/9/9/4K3k b - 1", "5c5b"],
    ])("%s の綴りは通す", (_name, startSfen, usiMove) => {
      expect(judgeGameOutcome({ startSfen, usiMoves: [usiMove] }, NO_LIMIT).success).toBe(true);
    });

    test("USI の綴りに余りが付いていたら、読める分だけ採らずに断る", () => {
      const result = judgeGameOutcome({ startSfen: TWO_KINGS, usiMoves: ["5i4i4i"] }, NO_LIMIT);
      expect(result).toEqual({
        success: false,
        error: { code: "unplayable_move", usiMove: "5i4i4i", ply: 1, sfen: TWO_KINGS },
      });
    });
  });
});

describe("createOutcomeJudge", () => {
  test("続きの手を積んで、棋譜の開始局面から組んだときと同じ答えを返す", () => {
    const judger = createOutcomeJudge();

    expect(judger.judge({ startSfen: TWO_KINGS, usiMoves: ["5i4i"] }, NO_LIMIT)).toEqual(Ok(null));
    expect(
      judger.judge({ startSfen: TWO_KINGS, usiMoves: repeat(KING_SHUFFLE, 3) }, NO_LIMIT),
    ).toEqual(Ok({ kind: "repetitionDraw", winner: null }));
  });

  test("同じ長さで手が違う列は、積んだ棋譜を使わずに組み直す", () => {
    const judger = createOutcomeJudge();

    judger.judge({ startSfen: BEFORE_CHECKMATE, usiMoves: ["5i4i"] }, NO_LIMIT);

    expect(judger.judge({ startSfen: BEFORE_CHECKMATE, usiMoves: ["6c5b"] }, NO_LIMIT)).toEqual(
      Ok({ kind: "checkmate", winner: "black" }),
    );
  });

  test("開始局面が違えば、指し手の列が続いていても組み直す", () => {
    const judger = createOutcomeJudge();

    judger.judge({ startSfen: HIRATE, usiMoves: [] }, NO_LIMIT);

    expect(judger.judge({ startSfen: BEFORE_CHECKMATE, usiMoves: ["6c5b"] }, NO_LIMIT)).toEqual(
      Ok({ kind: "checkmate", winner: "black" }),
    );
  });

  test("積む途中で落ちたら積みかけを捨て、次の裁定は組み直す", () => {
    const judger = createOutcomeJudge();

    judger.judge({ startSfen: TWO_KINGS, usiMoves: ["5i4i"] }, NO_LIMIT);
    const failed = judger.judge(
      { startSfen: TWO_KINGS, usiMoves: ["5i4i", "5a4a", "9i9h"] },
      NO_LIMIT,
    );

    expect(failed.success).toBe(false);
    expect(judger.judge({ startSfen: TWO_KINGS, usiMoves: ["5i4i", "5a4a"] }, NO_LIMIT)).toEqual(
      Ok(null),
    );
  });
});
