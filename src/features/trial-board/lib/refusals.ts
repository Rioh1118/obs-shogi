import { isSideToMoveInCheck } from "@/shared/lib/shogi/inCheck";

/** 「検討盤」を押して入れない理由。入れるなら `null` */
export type TrialEntryRefusal = "noPosition" | "inGame";

/**
 * 検討盤に入れるか。手の移動の帯のボタンとキーの割り当ての操作が同じ答えを使う。
 *
 * 対局を始めている間と対局中は、盤がどの棋譜を出していても入れない（仕様の判断 S5）。
 * 記録先が盤に開くたびに検討盤が途中で終わるのを避ける。
 */
export function trialEntryRefusal(sfen: string | null, inGame: boolean): TrialEntryRefusal | null {
  if (!sfen) return "noPosition";
  if (inGame) return "inGame";
  return null;
}

/** 入れないときの説明。局面が無いときはボタンの名前のまま */
export const TRIAL_ENTRY_REFUSAL_TEXT: Record<Exclude<TrialEntryRefusal, "noPosition">, string> = {
  inGame: "対局中は検討盤を使えません",
};

/** 「手番を渡す」を押せない理由。押せるなら `null` */
export type PassTurnRefusal = "notInTrial" | "inCheck";

/**
 * 「手番を渡す」を押せるか。検討盤の中の操作なので、棋譜盤では押せない。
 * 手番の側の玉に王手がかかっていれば、渡すと相手の玉を取れる局面になるので押せない（仕様の判断 S4）。
 */
export function passTurnRefusal(sfen: string | null, inTrial: boolean): PassTurnRefusal | null {
  if (!inTrial || !sfen) return "notInTrial";
  if (isSideToMoveInCheck(sfen)) return "inCheck";
  return null;
}

export const PASS_TURN_IN_CHECK_TEXT = "王手がかかっている局面では手番を渡せません";
