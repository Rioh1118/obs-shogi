import { useEffect, useState } from "react";
import { List, type RowComponentProps } from "react-window";
import { useAppConfig } from "@/entities/app-config";
import { useCommandKey, withKey } from "@/entities/keybinding";
import { indexHealth, usePositionSearch, type PositionHit } from "@/entities/search";
import { REFUSALS, type RefusalReason } from "@/features/position-search/lib/hitRefusals";
import { indexNote, noHitMessage } from "@/features/position-search/lib/searchWords";
import type { StartNavigationToHit } from "@/features/position-search/model/usePositionHitNavigation";
import { useSearchSession } from "@/features/position-search/model/useSearchSession";
import { getBaseName, toRelPath } from "@/shared/lib/path";
import Button from "@/shared/ui/Button/Button";
import InlineNotice from "@/shared/ui/notification/InlineNotice";
import "@/features/position-search/ui/PositionKifuList.scss";

const SHOWN_HITS = 5;
const ROW_HEIGHT = 32;
/** 矢印キーで局面を続けて移動する間、検索を開始しないで待つ時間 */
const SEARCH_DELAY_MS = 150;

type RowProps = {
  hits: PositionHit[];
  relPathOf: (hit: PositionHit) => string | null;
  onOpen: (hit: PositionHit) => void;
};

function HitButton({ hit, relPathOf, onOpen }: Omit<RowProps, "hits"> & { hit: PositionHit }) {
  const { tesuu, forkPointers } = hit.cursor;
  const relPath = relPathOf(hit);

  return (
    <button
      type="button"
      className="kifu-hits__row"
      title={relPath ?? undefined}
      onClick={() => onOpen(hit)}
    >
      <span className="kifu-hits__file">
        {relPath ? getBaseName(relPath) : "場所が分からない棋譜"}
      </span>
      <span className="kifu-hits__tesuu">
        {tesuu}手目{forkPointers.length > 0 && `、変化${forkPointers.length}`}
      </span>
    </button>
  );
}

function VirtualRow({ index, style, hits, ...rest }: RowComponentProps<RowProps>) {
  return (
    <div style={style}>
      <HitButton hit={hits[index]} relPathOf={rest.relPathOf} onOpen={rest.onOpen} />
    </div>
  );
}

function useIsSettled(): boolean {
  const [isSettled, setIsSettled] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setIsSettled(true), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  return isSettled;
}

type Props = {
  sfen: string;
  /** 偽の場合は、最初の5件だけを表示する */
  isExpanded: boolean;
  onExpand: () => void;
  startNavigationToHit: StartNavigationToHit;
  /** ヒットへの移動を開始した時点で呼び出す */
  onOpened: () => void;
};

/**
 * `sfen` の局面がある棋譜の一覧。マウントした後に、1回だけ検索する。
 *
 * 局面ごとに `key` を変更する。変更しないと、前の局面の棋譜を表示する。
 */
export default function PositionKifuList({
  sfen,
  isExpanded,
  onExpand,
  startNavigationToHit,
  onOpened,
}: Props) {
  const { config } = useAppConfig();
  const rootDir = config?.root_dir ?? null;
  const expandKey = useCommandKey("studyPositions.searchPosition");
  const { state, resolveHitAbsPath } = usePositionSearch();
  const isSettled = useIsSettled();
  const session = useSearchSession(isSettled ? sfen : null);
  const [refusal, setRefusal] = useState<RefusalReason | null>(null);

  const { hits, error, isStale } = session;
  const isSearching = !isSettled || session.isSearching;
  const health = indexHealth(state.index);
  const hasHits = hits.length > 0;

  const relPathOf = (hit: PositionHit) => {
    const absPath = resolveHitAbsPath(hit);
    return absPath && toRelPath(absPath, rootDir);
  };
  const open = (hit: PositionHit) => {
    const absPath = resolveHitAbsPath(hit);
    const outcome = absPath ? startNavigationToHit(absPath, hit.cursor) : "no-path";
    if (outcome === "started") onOpened();
    else setRefusal(outcome);
  };

  const none = noHitMessage({
    hasQuery: true,
    isSearching,
    error,
    indexHealth: health,
    sessionStale: isStale,
  });
  const note = hasHits ? indexNote(health, isStale)?.text : null;
  const partialError = hasHits && error ? `検索を完了できませんでした（${error}）。` : null;

  return (
    <section className="kifu-hits" aria-label="この局面がある棋譜">
      <header className="kifu-hits__head">
        <h4 className="kifu-hits__title">この局面がある棋譜</h4>
        <span className="kifu-hits__count" role="status">
          {hasHits && `${hits.length.toLocaleString()}件`}
        </span>
      </header>

      {refusal && <InlineNotice {...REFUSALS[refusal]} />}
      {!hasHits && (
        <p className="kifu-hits__note">
          {none.title}
          {none.detail && <span className="kifu-hits__detail">{none.detail}</span>}
        </p>
      )}
      {partialError && <p className="kifu-hits__note">{partialError}</p>}
      {note && <p className="kifu-hits__note">{note}</p>}
      {error && (
        <Button size="sm" onClick={session.retry}>
          もう一度検索
        </Button>
      )}

      {!isExpanded &&
        hits
          .slice(0, SHOWN_HITS)
          .map((hit, i) => <HitButton key={i} hit={hit} relPathOf={relPathOf} onOpen={open} />)}
      {isExpanded && hasHits && (
        <List<RowProps>
          className="kifu-hits__all"
          style={{ height: hits.length * ROW_HEIGHT }}
          rowCount={hits.length}
          rowHeight={ROW_HEIGHT}
          rowComponent={VirtualRow}
          rowProps={{ hits, relPathOf, onOpen: open }}
        />
      )}
      {!isExpanded && hits.length > SHOWN_HITS && (
        <Button
          size="sm"
          onClick={onExpand}
          title={expandKey ? withKey("すべて表示", expandKey) : undefined}
        >
          すべて表示
        </Button>
      )}
    </section>
  );
}
