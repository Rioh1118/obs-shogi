import type { GameOverReason, GameSessionView, Side } from "@/entities/game-session";
import { sideLabel } from "@/entities/game-session";

/**
 * 終局の結果を読むのに要る欄。何で終わったかは `ruledEnding` で分け、`detail` の文字列では分けない
 * （仕様の判断 P10。棋譜の書き手 `recordEnding` と同じ分け方）
 */
type Ended = Pick<Extract<GameSessionView, { kind: "over" }>, "result" | "ruledEnding">;
type RuledEnding = NonNullable<Ended["ruledEnding"]>;

/**
 * 勝敗の文（`☖後手の勝ち`）。勝敗が付かずに終わった回と、引き分けを分ける。
 *
 * 勝った側は先手・後手で書く。名前は対局者の行が持つ。名前で書くと、名前が空の対局者で
 * 「☖ の勝ち」になる（棋譜の結果の書き方も先手・後手。`research/game-over/game-over.md`）。
 *
 * 中断とアプリの異常は勝敗なし（ADR-0011 決定1。棋譜には中断と書く）。「引き分け」と出すと、
 * アプリの故障で終わった対局を引き分けと読ませる。
 */
export function gameResultLabel(ended: Ended): string {
  if (ended.result.winner === null) return hasNoWinner(ended) ? "勝敗なし" : "引き分け";
  return `${sideLabel(ended.result.winner)}の勝ち`;
}

/** 片側の対局者の結果。勝敗が付かずに終わった回は `null`（何も添えない） */
export function playerOutcome(ended: Ended, side: Side): "勝ち" | "負け" | "引き分け" | null {
  if (ended.result.winner === null) return hasNoWinner(ended) ? null : "引き分け";
  return ended.result.winner === side ? "勝ち" : "負け";
}

/**
 * 終局の理由。規則で終わった回は、どの規則か（詰み・千日手など）をそのまま理由にする。
 * 「規則による終局」はアプリの分け方で、棋譜も他の GUI も規則の名前で書く。
 * 局面を組めなかった・判定が投げた回はアプリの異常で、`detail` に何手目で詰まったかが入る。
 */
export function gameResultReason(ended: Ended): string {
  const { reason, detail } = ended.result;
  const base =
    reason === "rule" ? RULE_LABEL[ended.ruledEnding ?? "maxMoves"] : REASON_LABEL[reason];
  // 規則の名前で足りる回は添えない。Rust の手数の上限の `detail` は英文で、利用者に読ませる文ではない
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

/**
 * 規則の名前。裁定を送っていない `rule`（`ruledEnding` が `null`）は Rust の手数の上限なので、最大手数として読む。
 * `Record` なので、種別を足して画面の語を書かないと tsc が落ちる
 */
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
