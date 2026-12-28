import { isUsableFork, type JKFData, type JKFMove } from "@/entities/kifu/model/jkf";

function sanitizeJkfMoves(moves: JKFMove[]): JKFMove[] {
  return moves.map((m) => {
    if (!m.forks) return m;
    const cleanForks = m.forks.filter(isUsableFork).map((fork) => sanitizeJkfMoves(fork));
    return { ...m, forks: cleanForks.length > 0 ? cleanForks : undefined };
  });
}

/**
 * 最初の手がない変化を、変化の中の変化も含めて除いた棋譜を返す。
 *
 * 除いた変化より後の `forkIndex` は変わる。`ForkPointer` を作成する前の、棋譜を読み込む時点で
 * 呼び出す。
 */
export function sanitizeJkf(kifu: JKFData): JKFData {
  return { ...kifu, moves: sanitizeJkfMoves(kifu.moves) };
}
