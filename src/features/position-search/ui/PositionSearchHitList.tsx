import { useMemo } from "react";
import { List, useDynamicRowHeight } from "react-window";
import { useAppConfig } from "@/entities/app-config";
import { useLoadedKifuPath } from "@/entities/game";
import type { IndexHealth, PositionHit } from "@/entities/search";
import { noHitMessage } from "@/features/position-search/lib/searchWords";
import type { Continuation } from "@/features/position-search/model/useContinuation";
import { useFollowActiveRow } from "@/features/position-search/model/useFollowActiveRow";
import { PositionHitItem, type HitRowProps } from "@/features/position-search/ui/PositionHitItem";
import "@/features/position-search/ui/PositionSearchHitList.scss";

const DEFAULT_ROW_HEIGHT = 56;

type HitsProps = {
  hits: PositionHit[];
  activeIndex: number;
  continuation: Continuation;
  onActiveIndexChange: (next: number) => void;
  onAccept: (hit: PositionHit) => void;
  resolveAbsPath: (hit: PositionHit) => string | null;
};

function VirtualHits({
  hits,
  activeIndex,
  continuation,
  onActiveIndexChange,
  onAccept,
  resolveAbsPath,
}: HitsProps) {
  const { config } = useAppConfig();
  const rootDir = config?.root_dir ?? null;
  const loadedAbsPath = useLoadedKifuPath();

  const rowHeight = useDynamicRowHeight({ defaultRowHeight: DEFAULT_ROW_HEIGHT });
  const { listRef, onResize } = useFollowActiveRow(activeIndex);

  const rowProps = useMemo<HitRowProps>(
    () => ({
      hits,
      activeIndex,
      loadedAbsPath,
      rootDir,
      resolveAbsPath,
      continuation,
      onSelect: onActiveIndexChange,
      onAccept,
    }),
    [
      hits,
      activeIndex,
      loadedAbsPath,
      rootDir,
      resolveAbsPath,
      continuation,
      onActiveIndexChange,
      onAccept,
    ],
  );

  return (
    <List<HitRowProps>
      className="pos-search__listVirtual"
      // react-window の `List` は、`role="list"` の後に残りの props を展開するので、`role` を上書きできる。
      role="listbox"
      aria-label="検索結果"
      tabIndex={-1}
      style={{ height: "100%" }}
      rowCount={hits.length}
      rowHeight={rowHeight}
      rowComponent={PositionHitItem}
      rowProps={rowProps}
      overscanCount={8}
      onResize={onResize}
      listRef={listRef}
    />
  );
}

type Props = HitsProps & {
  isSearching: boolean;
  error: string | null;
  hasQuery: boolean;
  indexHealth: IndexHealth;
  sessionStale: boolean;
};

export default function PositionSearchHitList({
  isSearching,
  error,
  hasQuery,
  indexHealth,
  sessionStale,
  ...hitsProps
}: Props) {
  if (hitsProps.hits.length > 0) return <VirtualHits {...hitsProps} />;

  const { title, detail } = noHitMessage({
    hasQuery,
    isSearching,
    error,
    indexHealth,
    sessionStale,
  });
  return (
    <div className="pos-search__empty" role="status">
      <p className="pos-search__emptyTitle">{title}</p>
      {detail && <p>{detail}</p>}
    </div>
  );
}
