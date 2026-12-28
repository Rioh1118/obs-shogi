import "@/widgets/analysis-pane/ui/CandidatesSection.scss";
import MoveSequence from "@/widgets/analysis-pane/ui/MoveSequence";
import type { CandidateRow } from "@/widgets/analysis-pane/lib/candidateRows";
import { EMPTY_CANDIDATES } from "@/widgets/analysis-pane/lib/labels";

type CandidatesSectionProps = {
  rows: readonly CandidateRow[];
};

function CandidatesSection({ rows }: CandidatesSectionProps) {
  return (
    <section className="candidates-section">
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
