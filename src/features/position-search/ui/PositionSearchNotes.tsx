import { AlertTriangle } from "lucide-react";
import type { IndexNote } from "@/features/position-search/lib/searchWords";
import Button from "@/shared/ui/Button/Button";
import "@/features/position-search/ui/PositionSearchNotes.scss";

type Props = {
  hasBoardMoved: boolean;
  onSearchBoard: () => void;
  /** 検索が失敗した理由。ない場合は `null` */
  error: string | null;
  /** 失敗する前に、ヒットが届いたかどうか */
  hasHits: boolean;
  onRetry: () => void;
  indexNote: IndexNote | null;
  watchLost: boolean;
};

const WATCH_LOST: IndexNote = {
  text: "アプリの外での変更を、自動で反映できていません。",
  tone: "problem",
};

/** 結果の一覧の上に表示する、結果が古いこと、または不足していることの説明。 */
export default function PositionSearchNotes({
  hasBoardMoved,
  onSearchBoard,
  error,
  hasHits,
  onRetry,
  indexNote,
  watchLost,
}: Props) {
  const notes = [hasHits ? indexNote : null, watchLost ? WATCH_LOST : null].filter(
    (note) => note !== null,
  );

  return (
    <>
      {hasBoardMoved && (
        <div className="pos-search-notes__row">
          <span>盤の局面が変わりました</span>
          <Button size="sm" onClick={onSearchBoard}>
            今の局面で検索
          </Button>
        </div>
      )}
      {error && !hasBoardMoved && (
        <div className="pos-search-notes__row">
          <span className="pos-search-notes__error">
            {hasHits && `検索を完了できませんでした。全部の棋譜を検索できていません（${error}）。`}
          </span>
          <Button size="sm" onClick={onRetry}>
            もう一度検索
          </Button>
        </div>
      )}
      <div role="status">
        {notes.map(({ text, tone }) => (
          <p key={text} className={`pos-search-notes__note pos-search-notes__note--${tone}`}>
            {tone === "problem" && <AlertTriangle size={14} aria-hidden="true" />}
            <span>{text}</span>
          </p>
        ))}
      </div>
    </>
  );
}
