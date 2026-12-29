import type { RuledEnding } from "@/entities/game-session/model/types";

/** 画面と棋譜のコメントに記載する、裁定による終局の名前 */
export const RULED_ENDING_LABELS: Record<RuledEnding, string> = {
  checkmate: "詰み",
  stalemate: "手詰まり",
  repetitionDraw: "千日手",
  perpetualCheck: "連続王手の千日手",
  tryRule: "トライ",
  maxMoves: "最大手数",
  unplayable: "アプリの異常",
  judgeFailed: "アプリの異常",
};
