import type { PositionHit } from "@/entities/search";
import {
  useContinuation,
  type Continuation,
} from "@/features/position-search/model/useContinuation";
import "@/features/position-search/ui/PositionSearchContinuation.scss";

type Props = {
  activeHit: PositionHit | null;
  /** 先に読み込む棋譜 */
  prefetchAbsPath: string | null;
  resolveAbsPath: (hit: PositionHit) => string | null;
  ply: number;
};

function mutedTextOf(continuation: Continuation): string | null {
  switch (continuation.status) {
    case "loading":
      return "読み込み中…";
    case "failed":
      return continuation.reason;
    case "read":
      return continuation.moves.length === 0 ? "（続きなし）" : null;
  }
}

export default function PositionSearchContinuation({
  activeHit,
  prefetchAbsPath,
  resolveAbsPath,
  ply,
}: Props) {
  const hitAbsPath = activeHit && resolveAbsPath(activeHit);
  const continuation = useContinuation(activeHit, hitAbsPath, prefetchAbsPath, ply);
  const mutedText = mutedTextOf(continuation);

  return (
    <section className="pos-search-cont" aria-label={`続き${ply}手`}>
      <h3 className="pos-search-cont__head">続き（{ply}手）</h3>

      {mutedText !== null && <div className="pos-search-cont__body is-muted">{mutedText}</div>}
      {continuation.status === "read" && continuation.moves.length > 0 && (
        <div className="pos-search-cont__body">
          {continuation.moves.map((move, i) => (
            <span key={`${move}-${i}`}>{move}</span>
          ))}
        </div>
      )}
    </section>
  );
}
