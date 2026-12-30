import { describe, expect, test } from "vitest";
import type { GameOverReason, GameSessionView, Side } from "@/entities/game-session";
import {
  gameResultLabel,
  gameResultReason,
  gameResultSummary,
} from "@/widgets/play-view/lib/result";

type Ended = Pick<Extract<GameSessionView, { kind: "over" }>, "result" | "ruledEnding">;

function ended(
  reason: GameOverReason,
  winner: Side | null = null,
  ruledEnding: Ended["ruledEnding"] = null,
  detail: string | null = null,
): Ended & { blackName: string; whiteName: string; usiMoves: string[] } {
  return {
    result: { winner, reason, detail },
    ruledEnding,
    blackName: "佐藤",
    whiteName: "",
    usiMoves: ["7g7f", "3c3d"],
  };
}

describe("gameResultReason", () => {
  test("理由を原因の名詞で出す", () => {
    expect(gameResultReason(ended("resign", "white"))).toBe("投了");
    expect(gameResultReason(ended("aborted"))).toBe("中断");
    expect(gameResultReason(ended("rulingTimeout"))).toBe("アプリの異常");
  });

  test("規則で終わった回は、規則の名前を理由にし、detail を添えない", () => {
    expect(gameResultReason(ended("rule", "black", "checkmate", "詰み"))).toBe("詰み");
    expect(gameResultReason(ended("rule", null, "repetitionDraw", "千日手"))).toBe("千日手");
    expect(gameResultReason(ended("rule", "white", "perpetualCheck"))).toBe("連続王手の千日手");
  });

  test("裁定を送っていない規則の終局（Rust の手数の上限）は最大手数。英文の detail を出さない", () => {
    expect(gameResultReason(ended("rule", null, null, "the game reached the 2000 ply limit"))).toBe(
      "最大手数",
    );
  });

  test("局面を組めなかった回はアプリの異常とし、何手目で詰まったかを添える", () => {
    expect(
      gameResultReason(
        ended("rule", null, "unplayable", "3手目（7g7f）を指せないため終局にしました"),
      ),
    ).toBe("アプリの異常（3手目（7g7f）を指せないため終局にしました）");
    expect(gameResultReason(ended("rule", null, "judgeFailed"))).toBe("アプリの異常");
  });

  test("ほかの理由は detail を括弧で添え、空の detail は添えない", () => {
    expect(
      gameResultReason({
        ...ended("rulingTimeout"),
        result: { winner: null, reason: "rulingTimeout", detail: "no reply" },
      }),
    ).toBe("アプリの異常（no reply）");
    expect(gameResultReason(ended("aborted", null, null, ""))).toBe("中断");
  });
});

describe("gameResultLabel", () => {
  test("中断とアプリの異常は勝敗なし。引き分けと読ませない", () => {
    expect(gameResultLabel(ended("aborted"))).toBe("勝敗なし");
    expect(gameResultLabel(ended("rulingTimeout"))).toBe("勝敗なし");
    expect(gameResultLabel(ended("rule", null, "unplayable"))).toBe("勝敗なし");
    expect(gameResultLabel(ended("rule", null, "judgeFailed"))).toBe("勝敗なし");
  });

  test("規則で勝者が無いのは引き分け", () => {
    expect(gameResultLabel(ended("rule", null, "repetitionDraw"))).toBe("引き分け");
    expect(gameResultLabel(ended("rule", null, null))).toBe("引き分け");
  });

  test("勝った対局者の名前を書く。名前が空なら先手・後手で書く", () => {
    expect(gameResultLabel(ended("timeout", "black"))).toBe("☗佐藤の勝ち");
    expect(gameResultLabel(ended("resign", "white"))).toBe("☖後手の勝ち");
  });
});

describe("gameResultSummary", () => {
  test.each([
    [ended("resign", "white"), "2手で☗佐藤が投了"],
    [ended("timeout", "black"), "2手で☖後手が時間切れ"],
    [ended("declareWin", "black"), "2手で☗佐藤が入玉宣言"],
    [ended("rule", "black", "checkmate"), "2手で詰み"],
    [ended("engineFailure", "black", null, "crashed"), "2手でエンジンの異常（crashed）"],
    [ended("aborted"), "2手で中断"],
  ])("手数と理由を1文にする（%#）", (result, text) => {
    expect(gameResultSummary(result)).toBe(text);
  });
});
