import { describe, expect, test } from "vitest";
import { recordEnding } from "@/features/game-record/lib/recordEnding";

/** 仕様 `docs/spec/features/game-play.md` の「棋譜に書く結果」の表 */

type Over = Parameters<typeof recordEnding>[0];
type Reason = Over["result"]["reason"];
type Winner = Over["result"]["winner"];

function over(reason: Reason, winner: Winner, ruledEnding: Over["ruledEnding"] = null): Over {
  return { result: { reason, winner, detail: null }, ruledEnding };
}

describe("recordEnding", () => {
  test.each([
    [over("resign", "white"), "TORYO"],
    [over("timeout", "black"), "TIME_UP"],
    [over("declareWin", "black"), "KACHI"],
    [over("aborted", null), "CHUDAN"],
    [over("rulingTimeout", null), "CHUDAN"],
    [over("rule", "black", "checkmate"), "TSUMI"],
    [over("rule", null, "repetitionDraw"), "SENNICHITE"],
    [over("rule", null, "maxMoves"), "JISHOGI"],
    [over("rule", null, "unplayable"), "CHUDAN"],
    [over("rule", null, "judgeFailed"), "CHUDAN"],
  ])("%o は特殊な手 %s", (ended, special) => {
    expect(recordEnding(ended)).toEqual({ special });
  });

  test("裁定を送っていない rule は、Rust の手数の上限なので持将棋", () => {
    expect(recordEnding(over("rule", null))).toEqual({ special: "JISHOGI" });
  });

  test("裁定を送った後でも、Rust が別の理由で終局させたら、その理由で書く", () => {
    expect(recordEnding(over("timeout", "white", "checkmate"))).toEqual({ special: "TIME_UP" });
  });

  test.each([
    [over("rule", "black", "stalemate"), "対局の結果: 手詰まり。先手の勝ち"],
    [over("rule", "white", "perpetualCheck"), "対局の結果: 連続王手の千日手。後手の勝ち"],
    [over("rule", "black", "tryRule"), "対局の結果: トライ。先手の勝ち"],
    [over("engineFailure", "white"), "対局の結果: エンジンの異常。後手の勝ち"],
  ])("種類の無い終局 %o はコメント「%s」", (ended, comment) => {
    expect(recordEnding(ended)).toEqual({ comment });
  });

  test("勝者が居なければ引き分けと書く", () => {
    expect(recordEnding(over("engineFailure", null))).toEqual({
      comment: "対局の結果: エンジンの異常。引き分け",
    });
  });
});
