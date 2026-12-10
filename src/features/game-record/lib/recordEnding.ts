import type { GameSessionView, Side } from "@/entities/game-session";
import { JKFSpecial, type JKFSpecialType } from "@/entities/kifu/model/jkf";

type OverView = Extract<GameSessionView, { kind: "over" }>;

/**
 * 終局を記録先の棋譜にどう書くか。特殊な手を最後の手として足すか、
 * `JKFSpecial` にまだ種類が無い終局なら、最後の手のコメントに1行足す。
 */
export type RecordEnding = { special: JKFSpecialType } | { comment: string };

function resultLine(reason: string, winner: Side | null): string {
  const outcome = winner === null ? "引き分け" : winner === "black" ? "先手の勝ち" : "後手の勝ち";
  return `対局の結果: ${reason}。${outcome}`;
}

/**
 * 終局の結末から、記録先の棋譜に書く最後の手を組む（`docs/spec/features/game-play.md` の「棋譜に書く結果」）。
 *
 * Rust の `reason` を先に見る。`rule` のときだけ、フロントが送った裁定の種別（`ruledEnding`）で分ける。
 * 裁定を送った後に Rust が時間切れなどで先に終局させたなら、`reason` がそちらを指す。
 */
export function recordEnding(over: Pick<OverView, "result" | "ruledEnding">): RecordEnding {
  const { reason, winner } = over.result;
  switch (reason) {
    case "resign":
      return { special: JKFSpecial.TORYO };
    case "timeout":
      return { special: JKFSpecial.TIME_UP };
    // Rust の `declareWin` は宣言した側の勝ちだけを返す。不成立と24点法の引き分けを判定する者はまだ居ない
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
    // 裁定を送っていない `rule` は、Rust の手数の上限（`MAX_PLIES`）
    case "maxMoves":
    case null:
      return { special: JKFSpecial.JISHOGI };
    // 局面を組めなかった・判定が投げたのは、アプリの異常として中断で書く（ADR-0011 決定1）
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
