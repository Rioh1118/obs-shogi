import type { GameSessionView, Side } from "@/entities/game-session";
import { JKFSpecial, type JKFSpecialType } from "@/entities/kifu/model/jkf";

type OverView = Extract<GameSessionView, { kind: "over" }>;

export type RecordEnding = { special: JKFSpecialType } | { comment: string };

function resultLine(reason: string, winner: Side | null): string {
  const outcome = winner === null ? "引き分け" : winner === "black" ? "先手の勝ち" : "後手の勝ち";
  return `対局の結果: ${reason}。${outcome}`;
}

/** 終局を棋譜に記録する方法を返す。該当する特殊な手がない終局は、最後の指し手のコメントに記録する。 */
export function recordEnding(over: Pick<OverView, "result" | "ruledEnding">): RecordEnding {
  const { reason, winner } = over.result;
  switch (reason) {
    case "resign":
      return { special: JKFSpecial.TORYO };
    case "timeout":
      return { special: JKFSpecial.TIME_UP };
    case "declareWin":
      return { special: JKFSpecial.KACHI };
    case "aborted":
    case "rulingTimeout":
      return { special: JKFSpecial.CHUDAN };
    case "engineFailure":
      return { comment: resultLine("エンジンの異常", winner) };
    case "rule":
      return ruledRecordEnding(over.ruledEnding, winner);
  }
}

function ruledRecordEnding(ruled: OverView["ruledEnding"], winner: Side | null): RecordEnding {
  switch (ruled) {
    case "checkmate":
      return { special: JKFSpecial.TSUMI };
    case "repetitionDraw":
      return { special: JKFSpecial.SENNICHITE };
    case "maxMoves":
    case null:
      return { special: JKFSpecial.JISHOGI };
    case "unplayable":
    case "judgeFailed":
      return { special: JKFSpecial.CHUDAN };
    case "stalemate":
      return { comment: resultLine("手詰まり", winner) };
    case "perpetualCheck":
      return { comment: resultLine("連続王手の千日手", winner) };
    case "tryRule":
      return { comment: resultLine("トライ", winner) };
  }
}
