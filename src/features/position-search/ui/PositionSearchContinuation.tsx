import type { PositionHit } from "@/entities/search";
import type { KifuCache } from "@/features/position-search/model/kifuCache";
import {
  useContinuation,
  type Continuation,
} from "@/features/position-search/model/useContinuation";
import "@/features/position-search/ui/PositionSearchContinuation.scss";

const CONTINUATION_PLY = 5;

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

type Props = {
  cache: KifuCache;
  hit: PositionHit;
  /** `hit` の棋譜のパス */
  absPath: string;
};

/** ヒットの局面から先の指し手。 */
export default function PositionSearchContinuation({ cache, hit, absPath }: Props) {
  const continuation = useContinuation(cache, hit, absPath, CONTINUATION_PLY);
  const mutedText = mutedTextOf(continuation);
  if (mutedText !== null) return <span className="pos-search-cont is-muted">{mutedText}</span>;

  return (
    <span className="pos-search-cont">
      {continuation.status === "read" &&
        continuation.moves.map((move, i) => <span key={`${move}-${i}`}>{move}</span>)}
    </span>
  );
}
