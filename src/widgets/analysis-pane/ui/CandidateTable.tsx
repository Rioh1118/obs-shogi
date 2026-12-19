import { formatEvaluation } from "@/widgets/analysis-pane/lib/evaluation";
import { useState } from "react";
import { EMPTY_CANDIDATES, FROM_BOOK_TAG } from "@/widgets/analysis-pane/lib/labels";
import type { CandidateRow } from "@/widgets/analysis-pane/lib/candidateRows";
import "@/widgets/analysis-pane/ui/CandidateTable.scss";

type Props = {
  rows: readonly CandidateRow[];
};

/**
 * 候補手を列で揃えて出す（表示モード「表」）。列の意味はここで決まる。
 *
 * 定跡の表（`widgets/book-view/ui/BookTable.tsx`）は別の部品になっている。
 * コンテナ（枠・見出しの貼り付け・`td` の省略・空でも見出しを残す行）はほとんどの宣言が
 * 字面まで同じだが、TSX は重ならない —— こちらは行を選べて見出しを押せず、
 * あちらは選べなくて見出しを押せる。コンテナを共有するかは `docs/OPEN-QUESTIONS.md` の Q-016。
 *
 * 読み筋は1行に収める。折り返すと行の高さが揃わず、列で揃えるという表の取り柄が消える。
 * 入りきらない手は、手の途中でなく手の切れ目で省く。**切れた先へ届く手段は持たない**。
 * 題で出すと、読んでいる行のすぐ下を吹き出しが覆う。
 *
 * 行の選択は読む位置の目印で、ここから先へ動くものは何も無い。
 * 見せ方を跨いで持ち回らない —— 行モードに選択という概念が無いため。
 */
function CandidateTable({ rows }: Props) {
  // 選んだ候補が消えたら、どの行も選ばれていない状態になる。**最善手へは落ちない**
  // —— 目印なので、指す先が消えたら消えるのが素直
  const [selectedRank, setSelectedRank] = useState<number | null>(null);

  return (
    <div className="candidate-table">
      <table className="candidate-table__grid">
        <thead>
          <tr>
            <th scope="col" className="candidate-table__th--move">
              指し手
            </th>
            <th scope="col" className="candidate-table__th--score">
              評価値
            </th>
            <th scope="col">読み筋</th>
          </tr>
        </thead>
        <tbody>
          {/*
            **空でも見出しは残す。** 表ごと消すと、候補手が届いた瞬間に見出しが生えて
            下の行が押し下がる。行モード（`CandidatesSection`）とも位置が揃わない
          */}
          {rows.length === 0 && (
            <tr>
              <td className="candidate-table__empty" colSpan={3}>
                {EMPTY_CANDIDATES}
              </td>
            </tr>
          )}
          {rows.map((row) => (
            <tr
              key={row.rank}
              className={[
                "candidate-table__row",
                row.isBest ? "candidate-table__row--best" : "",
                row.rank === selectedRank ? "candidate-table__row--selected" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              aria-selected={row.rank === selectedRank}
              onClick={() => setSelectedRank(row.rank)}
            >
              <td className="candidate-table__move">
                {row.moves[0]?.move ?? "—"}
                {row.fromBook && <span className="candidate-table__book">{FROM_BOOK_TAG}</span>}
              </td>
              <td className="candidate-table__score">{formatEvaluation(row.evaluation)}</td>
              <td className="candidate-table__pv">
                {row.moves.map((m, i) => (
                  <span key={i}>{m.move} </span>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default CandidateTable;
