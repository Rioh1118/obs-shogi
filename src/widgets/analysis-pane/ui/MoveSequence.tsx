import { formatEvaluation } from "@/widgets/analysis-pane/lib/evaluation";
import type { FormattedMove } from "@/shared/lib/shogi/moveText";
import "@/widgets/analysis-pane/ui/MoveSequence.scss";
import { FROM_BOOK_TAG } from "@/widgets/analysis-pane/lib/labels";
import type { Evaluation } from "@/entities/engine";

type MoveSequenceProps = {
  moves: readonly FormattedMove[];
  evaluation?: Evaluation | null;
  /** 定跡の手で、エンジンが読んでいない。読み筋の前に `定跡` と添える */
  fromBook?: boolean;
};

function MoveSequence({ moves, evaluation, fromBook = false }: MoveSequenceProps) {
  return (
    <p className="move-sequence">
      <span className="move-sequence__evaluation">
        {evaluation !== undefined && evaluation !== null ? formatEvaluation(evaluation) : ""}
      </span>
      <span className="move-sequence__pv">
        {fromBook && <span className="move-sequence__book">{FROM_BOOK_TAG}</span>}
        {moves.map((moveData, index) => (
          <span key={index} className="move-sequence__move">
            {moveData.move}
          </span>
        ))}
      </span>
    </p>
  );
}

export default MoveSequence;
