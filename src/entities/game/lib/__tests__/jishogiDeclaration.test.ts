import { describe, expect, test } from "vitest";

import {
  judgeDeclaration,
  type DeclarationFailure,
  type DeclarationJudgment,
} from "@/entities/game/lib/jishogiDeclaration";
import type { JishogiRule } from "@/entities/game/lib/gameRules";
import type { Side } from "@/entities/game-session";

const DECLARABLE_28 = "4K4/RBGS4P/RBNLP4/9/9/9/9/9/4k4 b 2P 1";

const DECLARABLE_27 = "4K4/RBGS4P/RBNLP4/9/9/9/9/9/4k4 b P 1";

const TEN_PIECES_TEN_POINTS = "4K4/8G/GSNLPPPPP/9/9/9/9/9/4k4 b - 1";

function judge(sfen: string, side: Side, rule: JishogiRule): DeclarationJudgment {
  const result = judgeDeclaration(sfen, side, rule);
  if (!result.success) throw new Error(`判定できなかった: ${JSON.stringify(result.error)}`);
  return result.data;
}

describe("judgeDeclaration", () => {
  test.each<[JishogiRule]>([["none"], ["try"]])("設定が %s なら宣言そのものが起きない", (rule) => {
    expect(judge(DECLARABLE_28, "black", rule)).toBe("unavailable");
  });

  describe("27点法", () => {
    test("先手は28点で勝ち", () => {
      expect(judge(DECLARABLE_28, "black", "general27")).toBe("win");
    });

    test("先手は27点では負け", () => {
      expect(judge(DECLARABLE_27, "black", "general27")).toBe("lose");
    });
  });

  describe("24点法", () => {
    test("24点以上31点未満は引き分け", () => {
      expect(judge(DECLARABLE_28, "black", "general24")).toBe("draw");
    });

    test("24点未満は負け", () => {
      expect(judge(TEN_PIECES_TEN_POINTS, "black", "general24")).toBe("lose");
    });
  });

  test("手番でない側の宣言は負け", () => {
    expect(judge(DECLARABLE_28, "white", "general27")).toBe("lose");
  });

  test("SFEN が読めなければ判定しない", () => {
    const error: DeclarationFailure = { code: "unplayable_sfen", sfen: "startpos" };
    expect(judgeDeclaration("startpos", "black", "general27")).toEqual({
      success: false,
      error,
    });
  });
});
