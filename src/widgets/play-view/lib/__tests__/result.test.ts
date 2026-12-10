import { describe, expect, test } from "vitest";
import type { GameOverReason, GameResult, Side } from "@/entities/game-session";
import { gameResultLabel, gameResultReason } from "../result";

const PLAYERS = { blackName: "あなた", whiteName: "YaneuraOu" };

function resultWith(
  reason: GameOverReason,
  detail: string | null = null,
  winner: Side | null = null,
): GameResult {
  return { winner, reason, detail };
}

describe("gameResultReason", () => {
  /** 受け手の対処が正反対（中断は自分で押した、故障は書かないと気付けない）なので同じ語にしない */
  test("中断とアプリの異常を別の語にする", () => {
    expect(gameResultReason(resultWith("aborted"))).toBe("中断");
    expect(gameResultReason(resultWith("rulingTimeout"))).toBe("アプリの異常");
  });

  test("detail が付いていれば添え、空なら括弧を出さない", () => {
    expect(gameResultReason(resultWith("rule", "千日手"))).toBe("規則による終局（千日手）");
    expect(gameResultReason(resultWith("aborted", ""))).toBe("中断");
  });
});

describe("gameResultLabel", () => {
  test("中断とアプリの異常は引き分けと書かない", () => {
    expect(gameResultLabel(resultWith("aborted"), PLAYERS)).toBe("勝敗なし");
    expect(gameResultLabel(resultWith("rulingTimeout"), PLAYERS)).toBe("勝敗なし");
  });

  test("規則による引き分けは引き分けと書く", () => {
    expect(gameResultLabel(resultWith("rule", "千日手"), PLAYERS)).toBe("引き分け");
  });

  test("勝った側の記号と名前を出す", () => {
    expect(gameResultLabel(resultWith("resign", null, "white"), PLAYERS)).toBe("☖YaneuraOu の勝ち");
    expect(gameResultLabel(resultWith("timeout", null, "black"), PLAYERS)).toBe("☗あなた の勝ち");
  });
});
