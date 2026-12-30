import {
  RULED_ENDING_LABELS,
  oppositeSide,
  playerNameOf,
  sideGlyph,
  sideLabel,
  type GameOverReason,
  type GameSessionView,
  type Side,
} from "@/entities/game-session";

type Ended = Pick<Extract<GameSessionView, { kind: "over" }>, "result" | "ruledEnding">;
type Players = { blackName: string; whiteName: string };
type RuledEnding = NonNullable<Ended["ruledEnding"]>;

/** 手番の記号と名前を返す。名前が空の場合は、名前の代わりに「先手」または「後手」を使用する。 */
export function playerLabel(players: Players, side: Side): string {
  const name = playerNameOf(players, side);
  return name === "" ? sideLabel(side) : `${sideGlyph(side)}${name}`;
}

/** 勝った対局者、「引き分け」、「勝敗なし」のいずれかを返す。中断とアプリの異常は「勝敗なし」である。 */
export function gameResultLabel(ended: Ended & Players): string {
  if (ended.result.winner === null) return hasNoWinner(ended) ? "勝敗なし" : "引き分け";
  return `${playerLabel(ended, ended.result.winner)}の勝ち`;
}

/** 手数と終局の理由を、1つの文で返す。投了、時間切れ、入玉宣言は、その対局者を含める。 */
export function gameResultSummary(
  ended: Ended & Players & { usiMoves: readonly string[] },
): string {
  const actor = actorOf(ended);
  const who = actor === null ? "" : `${playerLabel(ended, actor)}が`;
  return `${ended.usiMoves.length}手で${who}${gameResultReason(ended)}`;
}

function actorOf({ result: { reason, winner } }: Ended): Side | null {
  if (winner === null) return null;
  if (reason === "declareWin") return winner;
  return reason === "resign" || reason === "timeout" ? oppositeSide(winner) : null;
}

/**
 * 終局の理由を返す。規則による終局は、規則の名前だけを返す。局面を作成できない場合と、判定に失敗した場合は、
 * 「アプリの異常」に `detail` を追加して返す。
 */
export function gameResultReason(ended: Ended): string {
  const { reason, detail } = ended.result;
  const base =
    reason === "rule" ? RULED_ENDING_LABELS[ended.ruledEnding ?? "maxMoves"] : REASON_LABEL[reason];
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
