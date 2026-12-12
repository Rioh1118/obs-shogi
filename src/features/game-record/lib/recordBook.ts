import type { JKFPlayer } from "json-kifu-format";
import type { ITimeFormat } from "json-kifu-format/dist/src/Formats";

import { colorToSide, fromUsiMove, toIMoveMoveFormat } from "@/entities/game";
import type { DecidedMove, Side } from "@/entities/game-session";
import { applyMoveWithBranch } from "@/entities/kifu/lib/applyMoveWithBranch";
import { playerAtMainLineEnd } from "@/entities/kifu/lib/buildPlayer";
import { cloneJkf } from "@/entities/kifu/lib/cloneJkf";
import type { JKFData } from "@/entities/kifu/model/jkf";
import type { RecordEnding } from "./recordEnding";
import { searchCommentLine } from "./searchComment";

/**
 * 対局の記録の棋譜。書き始める棋譜の本譜の後ろへ、決まった手を1手ずつ足していく。
 *
 * 持ち主は1つだけにする。`player.kifu` を書き換えるので、外へ渡すのは `recordJkf` の写しだけ。
 */
export type RecordBook = {
  /** 本譜の最後の手に居る */
  player: JKFPlayer;
  /** 手番ごとの消費時間の合計（秒）。JKF の `time.total` に書く */
  totalSeconds: Record<Side, number>;
};

/**
 * 書き始める棋譜から記録の棋譜を作る。`initialJkf` は複製するので、渡した側はそのまま使える。
 *
 * 合計の消費時間は、本譜の手が持つ `time.total` の最後の値から数え始める。
 *
 * @throws {Error} 本譜に盤上で再生できない手があるとき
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
 * 決まった手を本譜の最後に足し、消費時間を付ける。
 *
 * 足せなければ `false` を返し、棋譜は変えない。足せないのは、USI の綴りを盤の手へ戻せないときと、
 * 盤上で指せない手のとき。どちらも、記録の局面が対局と食い違っている。
 *
 * エンジンが指した手で読みが届いていれば、その手のコメントに読み筋の1行を書く（`searchCommentLine`）。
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

/**
 * 終局を本譜の最後に書く。特殊な手なら最後の手の後ろへ足し、コメントなら最後の手
 * （1手も無ければ開始局面）のコメントに1行足す。この後に手は足さないこと
 */
export function appendRecordEnding(book: RecordBook, ending: RecordEnding): void {
  const moves = book.player.kifu.moves;
  if ("special" in ending) {
    moves.push({ special: ending.special });
    return;
  }
  const last = moves[moves.length - 1];
  last.comments = [...(last.comments ?? []), ending.comment];
}

/** ヘッダに欄を書き足す。同じ名前の欄は書き換える */
export function stampRecordHeader(book: RecordBook, fields: Record<string, string>): void {
  Object.assign(book.player.kifu.header, fields);
}

/** 記録の棋譜のいまの中身。呼ぶたびに別の写しを返すので、盤へ渡しても後から書き換わらない */
export function recordJkf(book: RecordBook): JKFData {
  return cloneJkf(book.player.kifu as JKFData);
}

function timeOf(seconds: number): ITimeFormat {
  return {
    h: Math.floor(seconds / 3600),
    m: Math.floor(seconds / 60) % 60,
    s: seconds % 60,
  };
}

function secondsOf(time: ITimeFormat): number {
  return (time.h ?? 0) * 3600 + time.m * 60 + time.s;
}
