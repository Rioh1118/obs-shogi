import { formatEvaluation } from "@/widgets/analysis-pane/lib/evaluation";
import { useState, type ReactNode } from "react";
import { EMPTY_CANDIDATES, FROM_BOOK_TAG } from "@/widgets/analysis-pane/lib/labels";
import type { CandidateRow } from "@/widgets/analysis-pane/lib/candidateRows";
import "@/widgets/analysis-pane/ui/CandidateTable.scss";

type Props = {
  rows: readonly CandidateRow[];
  /** 見出しの行の右端に表示する内容。 */
  meta?: ReactNode;
};

function CandidateTable({ rows, meta }: Props) {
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
            <th scope="col">
              <div className="candidate-table__head">
                読み筋
                {meta}
              </div>
            </th>
          </tr>
        </thead>
        <tbody>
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
                <div className="candidate-table__line">
                  {row.moves.map((m, i) => (
                    <span key={i}>{m.move} </span>
                  ))}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default CandidateTable;
