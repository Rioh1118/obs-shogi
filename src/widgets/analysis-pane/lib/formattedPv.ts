import { formatMoveSequence, type FormattedMove } from "@/shared/lib/shogi/moveText";
import { MAX_VISIBLE_CANDIDATES } from "@/widgets/analysis-pane/lib/candidateRows";

const MAX_REMEMBERED = MAX_VISIBLE_CANDIDATES * 4;

const remembered = new Map<string, readonly FormattedMove[]>();

/** `sfen` の局面から指す USI の指し手を、表示する文字列に変換する。同じ引数には、保持している結果を返す。 */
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
