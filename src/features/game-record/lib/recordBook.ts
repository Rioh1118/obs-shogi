import type { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";

import { colorToSide, fromUsiMove, toIMoveMoveFormat } from "@/entities/game";
import type { DecidedMove, Side } from "@/entities/game-session";
import { applyMoveWithBranch } from "@/entities/kifu/lib/applyMoveWithBranch";
import { playerAtMainLineEnd } from "@/entities/kifu/lib/buildPlayer";
import { cloneJkf } from "@/entities/kifu/lib/cloneJkf";
import type { JKFData, JKFTime } from "@/entities/kifu/model/jkf";
import type { RecordEnding } from "@/features/game-record/lib/recordEnding";
import { searchCommentLine } from "@/features/game-record/lib/searchComment";

/** 対局を記録している棋譜。`totalSeconds` は、対局者ごとの消費時間の合計（秒） */
export type RecordBook = {
  player: KifuPlayer;
  totalSeconds: Record<Side, number>;
};

/**
 * 棋譜の複製から `RecordBook` を作成する。本譜の消費時間がある場合は、最後の合計から加算を続ける。
 *
 * @throws {Error} 本譜に、盤で再生できない手がある場合
 */
export function openRecordBook(initialJkf: JKFData): RecordBook {
  const player = playerAtMainLineEnd(cloneJkf(initialJkf));
  const totalSeconds: Record<Side, number> = { black: 0, white: 0 };
  for (const entry of player.kifu.moves) {
    if (entry.move?.color === undefined || entry.time === undefined) continue;
    totalSeconds[colorToSide(entry.move.color)] = secondsOf(entry.time.total);
  }
  return { player, totalSeconds };
}

/**
 * 対局で決定した指し手を、消費時間と読み筋のコメントと共に追加する。
 *
 * 現在の局面で指せない手の場合は、棋譜を変更しないで `false` を返す。
 */
export function appendDecidedMove(book: RecordBook, decided: DecidedMove): boolean {
  const { player } = book;
  const color = player.shogi.turn;
  const sfenBefore = player.shogi.toSFENString(player.tesuu + 1);
  const move = fromUsiMove(decided.usiMove, player.shogi, color);
  if (move === null) return false;

  try {
    applyMoveWithBranch(player, toIMoveMoveFormat(move));
  } catch {
    return false;
  }

  const side = colorToSide(color);
  const seconds = Math.floor(decided.elapsedMs / 1000);
  book.totalSeconds[side] += seconds;
  const entry = player.currentStream[player.tesuu];
  entry.time = {
    now: timeOf(seconds),
    total: timeOf(book.totalSeconds[side]),
  };
  const line = decided.search && searchCommentLine(sfenBefore, decided.usiMove, decided.search);
  if (line) entry.comments = [line];
  return true;
}

/** 終局を追加する。追加した後は、`appendDecidedMove` で指し手を追加しない。 */
export function appendRecordEnding(book: RecordBook, ending: RecordEnding): void {
  const moves = book.player.kifu.moves;
  if ("special" in ending) {
    moves.push({ special: ending.special });
    return;
  }
  const last = moves[moves.length - 1];
  last.comments = [...(last.comments ?? []), ending.comment];
}

export function stampRecordHeader(book: RecordBook, fields: Record<string, string>): void {
  Object.assign(book.player.kifu.header, fields);
}

/** 現在の棋譜の複製を返す。後で `book` を変更しても、返した値は変わらない。 */
export function recordJkf(book: RecordBook): JKFData {
  return cloneJkf(book.player.kifu as JKFData);
}

function timeOf(seconds: number): JKFTime {
  return {
    h: Math.floor(seconds / 3600),
    m: Math.floor(seconds / 60) % 60,
    s: seconds % 60,
  };
}

function secondsOf(time: JKFTime): number {
  return (time.h ?? 0) * 3600 + time.m * 60 + time.s;
}
