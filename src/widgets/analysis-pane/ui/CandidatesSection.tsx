import type { ReactNode } from "react";
import "@/widgets/analysis-pane/ui/CandidatesSection.scss";
import MoveSequence from "@/widgets/analysis-pane/ui/MoveSequence";
import type { CandidateRow } from "@/widgets/analysis-pane/lib/candidateRows";
import { EMPTY_CANDIDATES } from "@/widgets/analysis-pane/lib/labels";

type CandidatesSectionProps = {
  rows: readonly CandidateRow[];
  /** 見出しの行の右端に表示する内容。 */
  meta?: ReactNode;
};

function CandidatesSection({ rows, meta }: CandidatesSectionProps) {
  return (
    <section className="candidates-section">
      {meta && <div className="candidates-section__head">{meta}</div>}
      {rows.map((row) => (
        <MoveSequence
          key={row.rank}
          moves={row.moves}
          evaluation={row.evaluation}
          fromBook={row.fromBook}
        />
      ))}
      {rows.length === 0 && <p className="candidates-section__empty">{EMPTY_CANDIDATES}</p>}
    </section>
  );
}

export default CandidatesSection;
