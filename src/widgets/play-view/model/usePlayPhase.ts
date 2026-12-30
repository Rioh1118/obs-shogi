import { useGameSession } from "@/entities/game-session";
import { useGameRecord } from "@/features/game-record";
import { playPhaseOf, type PlayPhase } from "@/widgets/play-view/lib/playPhase";
import { useClosedResult } from "@/widgets/play-view/model/closedResult";

/** 対局のビューに表示する段階を返す。結果の表示を終了した対局は、対局がない段階として扱う。 */
export function usePlayPhase(): PlayPhase {
  const { view } = useGameSession();
  const { record } = useGameRecord();
  const closed = useClosedResult();
  const phase = playPhaseOf(view, record);

  if (phase.kind === "over" && phase.gameId === closed) {
    return { kind: "idle", eventsUnavailable: null };
  }
  return phase;
}
