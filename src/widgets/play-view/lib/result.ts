import type { GameOverReason, GameSessionView, Side } from "@/entities/game-session";
import { sideLabel } from "@/entities/game-session";

type Ended = Pick<Extract<GameSessionView, { kind: "over" }>, "result" | "ruledEnding">;
type RuledEnding = NonNullable<Ended["ruledEnding"]>;

/** 勝った側、「引き分け」、「勝敗なし」のいずれかを返す。中断とアプリの異常は「勝敗なし」である。 */
export function gameResultLabel(ended: Ended): string {
  if (ended.result.winner === null) return hasNoWinner(ended) ? "勝敗なし" : "引き分け";
  return `${sideLabel(ended.result.winner)}の勝ち`;
}

/** 対局者の結果を返す。勝敗がない終局の場合は `null` を返す。 */
export function playerOutcome(ended: Ended, side: Side): "勝ち" | "負け" | "引き分け" | null {
  if (ended.result.winner === null) return hasNoWinner(ended) ? null : "引き分け";
  return ended.result.winner === side ? "勝ち" : "負け";
}

/**
 * 終局の理由を返す。規則による終局は、規則の名前だけを返す。局面を作成できない場合と、判定に失敗した場合は、
 * 「アプリの異常」に `detail` を追加して返す。
 */
export function gameResultReason(ended: Ended): string {
  const { reason, detail } = ended.result;
  const base =
    reason === "rule" ? RULE_LABEL[ended.ruledEnding ?? "maxMoves"] : REASON_LABEL[reason];
  if (detail === null || detail === "" || isRuleItself(ended)) return base;
  return `${base}（${detail}）`;
}

function hasNoWinner(ended: Ended): boolean {
  const { reason } = ended.result;
  if (reason === "aborted" || reason === "rulingTimeout") return true;
  return reason === "rule" && isAppFailure(ended.ruledEnding);
}

function isAppFailure(ruled: RuledEnding | null): boolean {
  return ruled === "unplayable" || ruled === "judgeFailed";
}

function isRuleItself(ended: Ended): boolean {
  return ended.result.reason === "rule" && !isAppFailure(ended.ruledEnding);
}

const REASON_LABEL: Record<GameOverReason, string> = {
  resign: "投了",
  declareWin: "入玉宣言",
  timeout: "時間切れ",
  engineFailure: "エンジンの異常",
  rule: "規則による終局",
  aborted: "中断",
  rulingTimeout: "アプリの異常",
};

const RULE_LABEL: Record<RuledEnding, string> = {
  checkmate: "詰み",
  stalemate: "手詰まり",
  repetitionDraw: "千日手",
  perpetualCheck: "連続王手の千日手",
  tryRule: "トライ",
  maxMoves: "最大手数",
  unplayable: "アプリの異常",
  judgeFailed: "アプリの異常",
};
