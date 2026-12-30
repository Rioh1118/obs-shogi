import type { Continuation } from "@/features/position-search/model/useContinuation";
import "@/features/position-search/ui/PositionSearchContinuation.scss";

function mutedTextOf(continuation: Continuation): string | null {
  switch (continuation.status) {
    case "loading":
      return "読み込み中…";
    case "failed":
      return continuation.reason;
    case "read":
      return continuation.moves.length === 0 ? "続きの手はありません" : null;
  }
}

/** 選択しているヒットの局面から先の指し手。 */
export default function PositionSearchContinuation({
  continuation,
}: {
  continuation: Continuation;
}) {
  const mutedText = mutedTextOf(continuation);
  if (mutedText !== null) return <span className="pos-search-cont is-muted">{mutedText}</span>;

  return (
    <span className="pos-search-cont">
      {continuation.status === "read" &&
        continuation.moves.map((move, i) => <span key={`${move}-${i}`}>{move}</span>)}
    </span>
  );
}
