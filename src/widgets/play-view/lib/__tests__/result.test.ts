import { describe, expect, test } from "vitest";
import type { GameOverReason, GameResult, Side } from "@/entities/game-session";
import { gameResultLabel, gameResultReason, playerOutcome } from "../result";

function resultWith(
  reason: GameOverReason,
  detail: string | null = null,
  winner: Side | null = null,
): GameResult {
  return { winner, reason, detail };
}

describe("gameResultReason", () => {
  test("理由を原因の名詞で出す", () => {
    expect(gameResultReason(resultWith("resign"))).toBe("投了");
    expect(gameResultReason(resultWith("aborted"))).toBe("中断");
    expect(gameResultReason(resultWith("rulingTimeout"))).toBe("アプリの異常");
  });

  test("規則で終わった回は、規則の名前をそのまま理由にする", () => {
    expect(gameResultReason(resultWith("rule", "詰み", "black"))).toBe("詰み");
    expect(gameResultReason(resultWith("rule", "千日手"))).toBe("千日手");
  });

  test("規則の名前が無ければ「規則による終局」と出す", () => {
    expect(gameResultReason(resultWith("rule"))).toBe("規則による終局");
    expect(gameResultReason(resultWith("rule", ""))).toBe("規則による終局");
  });

  test("ほかの理由は detail を括弧で添え、空の detail は添えない", () => {
    expect(gameResultReason(resultWith("rulingTimeout", "no reply"))).toBe(
      "アプリの異常（no reply）",
    );
    expect(gameResultReason(resultWith("aborted", ""))).toBe("中断");
  });
});

describe("gameResultLabel", () => {
  test("中断とアプリの異常は勝敗なし。引き分けと読ませない", () => {
    expect(gameResultLabel(resultWith("aborted"))).toBe("勝敗なし");
    expect(gameResultLabel(resultWith("rulingTimeout"))).toBe("勝敗なし");
  });

  test("規則で勝者が無いのは引き分け", () => {
    expect(gameResultLabel(resultWith("rule", "千日手"))).toBe("引き分け");
  });

  test("勝った側を先手・後手で書く", () => {
    expect(gameResultLabel(resultWith("resign", null, "white"))).toBe("☖後手の勝ち");
    expect(gameResultLabel(resultWith("timeout", null, "black"))).toBe("☗先手の勝ち");
  });
});

describe("playerOutcome", () => {
  test("勝った側は勝ち、もう一方は負け", () => {
    const result = resultWith("resign", null, "white");
    expect(playerOutcome(result, "white")).toBe("勝ち");
    expect(playerOutcome(result, "black")).toBe("負け");
  });

  test("引き分けは両方に引き分け、勝敗なしは何も添えない", () => {
    expect(playerOutcome(resultWith("rule", "千日手"), "black")).toBe("引き分け");
    expect(playerOutcome(resultWith("aborted"), "black")).toBeNull();
  });
});
