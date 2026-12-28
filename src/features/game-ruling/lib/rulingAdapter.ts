import {
  createOutcomeJudge,
  type GameOutcome,
  type GameOutcomeFailure,
  type GameRules,
} from "@/entities/game";
import type { GameProgressView, GameRuling, RulingAdapter } from "@/entities/game-session";

/**
 * 対局の規則に従って裁定する `RulingAdapter` を作成する。
 *
 * 局面を判定できない場合は、例外にしないで、勝者がない終局（`unplayable`）を返す。
 */
export function createRulingAdapter(rules: GameRules): RulingAdapter {
  const judge = createOutcomeJudge();

  return {
    judge: (progress: GameProgressView): GameRuling => {
      const judged = judge.judge({ ...progress }, rules);
      if (!judged.success) {
        return {
          kind: "over",
          ending: "unplayable",
          winner: null,
          detail: unplayableDetail(judged.error),
        };
      }
      return judged.data === null ? { kind: "continue" } : toRuling(judged.data);
    },
  };
}

function toRuling(outcome: GameOutcome): GameRuling {
  return {
    kind: "over",
    ending: outcome.kind,
    winner: outcome.winner,
    detail: OUTCOME_DETAIL[outcome.kind],
  };
}

const OUTCOME_DETAIL: Record<GameOutcome["kind"], string> = {
  checkmate: "詰み",
  stalemate: "手詰まり",
  repetitionDraw: "千日手",
  perpetualCheck: "連続王手の千日手",
  tryRule: "トライルール",
  maxMoves: "最大手数",
};

function unplayableDetail(failure: GameOutcomeFailure): string {
  return failure.code === "unplayable_start_sfen"
    ? "開始局面を読めないため終局にしました"
    : `${failure.ply}手目（${failure.usiMove}）を指せないため終局にしました`;
}
