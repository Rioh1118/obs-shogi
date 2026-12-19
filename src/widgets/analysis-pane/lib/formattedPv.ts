import { formatMoveSequence, type FormattedMove } from "@/shared/lib/shogi/moveText";
import { MAX_VISIBLE_CANDIDATES } from "@/widgets/analysis-pane/lib/candidateRows";

/** 覚えておく読み筋の数。表に並ぶ本数の数回分あれば、変わらなかった読み筋は次の更新で当たる */
const MAX_REMEMBERED = MAX_VISIBLE_CANDIDATES * 4;

const remembered = new Map<string, readonly FormattedMove[]>();

/**
 * 読み筋を日本語表記にする（`formatMoveSequence`）。同じ局面と手順なら前に組んだ結果を返す。
 * 候補手は更新のたびに全部届くが、多くの読み筋は前の更新と同じで、盤から組み直すのは無駄になる
 */
export function formatPv(sfen: string | null, moves: string[]): readonly FormattedMove[] {
  if (!sfen) return formatMoveSequence(sfen, moves);
  const key = `${sfen}\n${moves.join(" ")}`;
  const known = remembered.get(key);
  if (known) {
    remembered.delete(key);
    remembered.set(key, known);
    return known;
  }
  const formatted = formatMoveSequence(sfen, moves);
  remembered.set(key, formatted);
  if (remembered.size > MAX_REMEMBERED) {
    const oldest = remembered.keys().next().value;
    if (oldest !== undefined) remembered.delete(oldest);
  }
  return formatted;
}
