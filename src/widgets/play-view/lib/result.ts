import type { GameOverReason, GameResult, Side } from "@/entities/game-session";
import { sideLabel } from "@/entities/game-session";

/**
 * 勝敗の文（`☖後手の勝ち`）。勝者が居ないことと、引き分けたことを分ける。
 *
 * 勝った側は先手・後手で書く。名前は対局者の行が持つ。名前で書くと、名前が空の対局者で
 * 「☖ の勝ち」になる（棋譜の結果の書き方も先手・後手。`research/game-over/game-over.md`）。
 *
 * `winner` が `null` になるのは3通りで、うち中断とアプリの異常は勝敗を付けずに終わった回
 * （ADR-0011 決定1）。「引き分け」と出すと、アプリの故障で終わった対局を引き分けと読ませる。
 * 残る `rule`（千日手・最大手数）が本物の引き分け。
 */
export function gameResultLabel(result: GameResult): string {
  if (result.winner === null) return NO_WINNER.has(result.reason) ? "勝敗なし" : "引き分け";
  return `${sideLabel(result.winner)}の勝ち`;
}

/** 片側の対局者の結果。勝敗が付かずに終わった回は `null`（何も添えない） */
export function playerOutcome(result: GameResult, side: Side): "勝ち" | "負け" | "引き分け" | null {
  if (result.winner === null) return NO_WINNER.has(result.reason) ? null : "引き分け";
  return result.winner === side ? "勝ち" : "負け";
}

/** 勝敗が付かずに終わる理由。`engineFailure` は落ちた側の負けとして勝者が付くので入らない */
const NO_WINNER: ReadonlySet<GameOverReason> = new Set<GameOverReason>([
  "aborted",
  "rulingTimeout",
]);

/**
 * 終局の理由。
 *
 * 規則で終わった回は、どの規則か（詰み・千日手など）をそのまま理由にする。「規則による終局」は
 * アプリの分け方で、棋譜も他の GUI も規則の名前で書く。ほかの理由は、`detail` が付いていれば添える。
 * `detail` は Rust が入れた英文のこともある（裁定が返らなかった説明）。
 */
export function gameResultReason(result: GameResult): string {
  const detail = result.detail === null || result.detail === "" ? null : result.detail;
  if (result.reason === "rule" && detail !== null) return detail;
  const base = REASON_LABEL[result.reason];
  return detail === null ? base : `${base}（${detail}）`;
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
