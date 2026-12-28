import { isSideToMoveInCheck } from "@/shared/lib/shogi/inCheck";

export type TrialEntryRefusal = "noPosition" | "inGame";

/** 検討盤に入れない理由を返す。入れる場合は `null` を返す。 */
export function trialEntryRefusal(sfen: string | null, inGame: boolean): TrialEntryRefusal | null {
  if (!sfen) return "noPosition";
  if (inGame) return "inGame";
  return null;
}

export const TRIAL_ENTRY_REFUSAL_TEXT: Record<Exclude<TrialEntryRefusal, "noPosition">, string> = {
  inGame: "対局中は検討盤を使えません",
};

export type PassTurnRefusal = "notInTrial" | "inCheck";

/** 手番を渡せない理由を返す。渡せる場合は `null` を返す。 */
export function passTurnRefusal(sfen: string | null, inTrial: boolean): PassTurnRefusal | null {
  if (!inTrial || !sfen) return "notInTrial";
  if (isSideToMoveInCheck(sfen)) return "inCheck";
  return null;
}

export const PASS_TURN_IN_CHECK_TEXT = "王手がかかっている局面では手番を渡せません";
