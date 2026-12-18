import { isSideToMoveInCheck } from "@/shared/lib/shogi/inCheck";

/** 「手番を渡す」を押せない理由。押せるなら `null` */
export type PassTurnRefusal = "noPosition" | "inCheck" | "inGame";

/**
 * 「手番を渡す」を押せるか。右端のボタンとキーの割り当ての操作が同じ答えを使う。
 *
 * 対局を始めている間と対局中は、盤がどの棋譜を出していても押せない（仕様の判断 S5）。
 * 記録先が盤に開くたびに検討盤が途中で終わるのを避ける。
 */
export function passTurnRefusal(sfen: string | null, inGame: boolean): PassTurnRefusal | null {
  if (!sfen) return "noPosition";
  if (inGame) return "inGame";
  if (isSideToMoveInCheck(sfen)) return "inCheck";
  return null;
}

/** 押せないときの説明。局面が無いときはボタンの名前のまま */
export const PASS_TURN_REFUSAL_TEXT: Record<Exclude<PassTurnRefusal, "noPosition">, string> = {
  inGame: "対局中は検討盤を使えません",
  inCheck: "王手がかかっている局面では手番を渡せません",
};
