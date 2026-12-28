import { moveToReadableKifu } from "@/shared/lib/shogi/notation";
import type { JKFMove } from "@/entities/kifu/model/jkf";
import type { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";

/**
 * 指し手または特殊な手の表記を返す（例: `☗７六歩`、`☖同　角不成`、`投了`）。どちらもない場合は、
 * 空の文字列を返す。
 *
 * 手番、「同」、相対表記（右、左、打など）は、JKF の `color`、`same`、`relative` だけから作成する。
 * 棋譜の読み込みと `applyMoveWithBranch` が、この3つを設定する。設定していない手を渡すと、例外を
 * 発生させないで、誤った表記を返す。
 */
export function readableMove(mf: JKFMove): string {
  if (!mf.move && !mf.special) return "";
  const extension = !mf.move && mf.special ? EXTENSION_SPECIAL_NAMES[mf.special] : undefined;
  return extension ?? moveToReadableKifu(mf);
}

const EXTENSION_SPECIAL_NAMES: Readonly<Record<string, string>> = {
  FUSENSHO: "不戦勝",
  FUSENPAI: "不戦敗",
  FUUJITE: "封じ手",
  MAX_MOVES: "最大手数",
};

/** `player` の現在の手の表記を返す。開始局面の場合は「開始局面」を返す */
export function readableCurrentMove(player: KifuPlayer): string {
  if (player.tesuu === 0) return "開始局面";
  const mf = player.currentStream[player.tesuu];
  return mf ? readableMove(mf) : "";
}

/** 次の手の変化ごとに、最初の手の表記を返す。配列の添字は `forks` の添字と一致する */
export function readableNextForks(player: KifuPlayer): string[] {
  const next = player.currentStream[player.tesuu + 1];
  return (next?.forks ?? []).map((fork) => (fork[0] ? readableMove(fork[0]) : ""));
}
