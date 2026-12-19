import { describe, expect, test } from "vitest";
import type { GameOverReason, GameSessionView, Side } from "@/entities/game-session";
import { gameResultLabel, gameResultReason, playerOutcome } from "@/widgets/play-view/lib/result";

type Ended = Pick<Extract<GameSessionView, { kind: "over" }>, "result" | "ruledEnding">;

function ended(
  reason: GameOverReason,
  winner: Side | null = null,
  ruledEnding: Ended["ruledEnding"] = null,
  detail: string | null = null,
): Ended {
  return { result: { winner, reason, detail }, ruledEnding };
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

  test("勝った側を先手・後手で書く", () => {
    expect(gameResultLabel(ended("resign", "white"))).toBe("☖後手の勝ち");
    expect(gameResultLabel(ended("timeout", "black"))).toBe("☗先手の勝ち");
  });
});

describe("playerOutcome", () => {
  test("勝った側は勝ち、もう一方は負け", () => {
    const result = ended("resign", "white");
    expect(playerOutcome(result, "white")).toBe("勝ち");
    expect(playerOutcome(result, "black")).toBe("負け");
  });

  test("引き分けは両方に引き分け、勝敗なしは何も添えない", () => {
    expect(playerOutcome(ended("rule", null, "repetitionDraw"), "black")).toBe("引き分け");
    expect(playerOutcome(ended("aborted"), "black")).toBeNull();
    expect(playerOutcome(ended("rule", null, "unplayable"), "white")).toBeNull();
  });
});
