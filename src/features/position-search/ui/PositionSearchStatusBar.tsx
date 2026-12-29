import "@/features/position-search/ui/PositionSearchStatusBar.scss";

import type { IndexHealth } from "@/entities/search";
import { indexNote } from "@/features/position-search/lib/searchWords";

type Props = {
  hitsCount: number;
  statusText: string;
  indexHealth: IndexHealth;
  sessionStale: boolean;
  watchLost: boolean;
  error: string | null;
};

const WATCH_LOST_NOTE = "アプリ外の変更を自動で反映できていません";

export default function PositionSearchStatusBar({
  hitsCount,
  statusText,
  indexHealth,
  sessionStale,
  watchLost,
  error,
}: Props) {
  const note = indexNote(indexHealth);

  return (
    <section className="pos-search-status" aria-label="検索状態">
      <span className="pos-search-status__item">一致: {hitsCount}</span>
      <span className="pos-search-status__item">{statusText}</span>

      {note && (
        <span className="pos-search-status__item pos-search-status__item--warn">{note}</span>
      )}

      {watchLost && (
        <span className="pos-search-status__item pos-search-status__item--warn">
          {WATCH_LOST_NOTE}
        </span>
      )}

      {!note && sessionStale && (
        <span className="pos-search-status__item pos-search-status__item--warn">
          検索中に索引が動きました
        </span>
      )}

      {error && (
        <span className="pos-search-status__item pos-search-status__item--error">{error}</span>
      )}
    </section>
  );
}
