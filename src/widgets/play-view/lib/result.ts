import type { GameOverReason, GameResult } from "@/entities/game-session";
import { sideGlyph } from "@/entities/game-session";

/**
 * 勝敗の文。勝者が居ないことと、引き分けたことを分ける。
 *
 * `winner` が `null` になるのは3通りで、うち中断とアプリの異常は勝敗を付けずに終わった回
 * （ADR-0011 決定1）。「引き分け」と出すと、アプリの故障で終わった対局を引き分けと読ませる。
 * 残る `rule`（千日手・最大手数）が本物の引き分け。
 */
export function gameResultLabel(
  result: GameResult,
  players: { blackName: string; whiteName: string },
): string {
  if (result.winner === null) return NO_WINNER.has(result.reason) ? "勝敗なし" : "引き分け";
  const name = result.winner === "black" ? players.blackName : players.whiteName;
  return `${sideGlyph(result.winner)}${name} の勝ち`;
}

/** 勝敗が付かずに終わる理由。`engineFailure` は落ちた側の負けとして勝者が付くので入らない */
const NO_WINNER: ReadonlySet<GameOverReason> = new Set<GameOverReason>([
  "aborted",
  "rulingTimeout",
]);

/**
 * 終局の理由。`detail` が付いていれば添える。
 *
 * `detail` は Rust が入れた英文のこともある（手数の上限、裁定が返らなかった説明）。
 */
export function gameResultReason(result: GameResult): string {
  const base = REASON_LABEL[result.reason];
  return result.detail === null || result.detail === "" ? base : `${base}（${result.detail}）`;
}

/** 原因を表す名詞で揃える（ADR-0011 決定1）。`Record` なので、理由を足して画面の語を書かないと tsc が落ちる */
const REASON_LABEL: Record<GameOverReason, string> = {
  resign: "投了",
  declareWin: "入玉宣言",
  timeout: "時間切れ",
  engineFailure: "エンジンの異常",
  rule: "規則による終局",
  aborted: "中断",
  rulingTimeout: "アプリの異常",
};
