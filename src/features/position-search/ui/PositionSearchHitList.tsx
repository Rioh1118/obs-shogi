import { useMemo } from "react";
import { useDynamicRowHeight } from "react-window";
import { useAppConfig } from "@/entities/app-config";
import { toRelPath } from "@/shared/lib/path";
import "@/features/position-search/ui/PositionSearchHitList.scss";
import { useLoadedKifuPath } from "@/entities/game";
import type { IndexHealth, PositionHit } from "@/entities/search";
import { VirtualHitRow, type HitRowProps } from "@/features/position-search/ui/VirtualHitRow";
import { VirtualList } from "@/features/position-search/ui/VirtualList";

type Props = {
  hits: PositionHit[];
  activeIndex: number;
  onActiveIndexChange: (next: number) => void;
  onAccept: (hit: PositionHit) => void;
  isSearching: boolean;
  error: string | null;
  resolveAbsPath: (hit: PositionHit) => string | null;

  hasQuery: boolean;
  indexHealth: IndexHealth;
  sessionStale: boolean;
};

function emptyReason(health: IndexHealth, sessionStale: boolean): string {
  switch (health) {
    case "notRefreshed":
      return "一致する棋譜がありません（索引を更新できていないので、最近の追加は反映されていません）";
    case "buildFailed":
      return "索引を作成できなかったので検索できません（ワークスペースを読めるか確認してください）";
    case "partiallyIndexed":
      return "一致する棋譜がありません（索引に入れられなかった棋譜があるので、そこには当たりません）";
    case "notRefreshedAndPartiallyIndexed":
      return "一致する棋譜がありません（索引を更新できておらず、入れられなかった棋譜もあります）";
    case "partiallyUnreadableAndIndexed":
      return "一致する棋譜がありません（読めなかった場所と、索引に入れられなかった棋譜の両方があります）";
    case "partiallyUnreadable":
      return "一致する棋譜がありません（読み取れなかった場所があるので、そこの棋譜は検索に出ないか、最新でない可能性があります）";
    case "building":
      return "一致する棋譜がありません（索引の更新中なので、増える場合があります）";
    case "notStarted":
      return "一致する棋譜がありません（索引がまだ作成されていません）";
    case "ok":
      return sessionStale
        ? "一致する棋譜がありません（検索中に索引が動いたので、取り直すと変わる場合があります）"
        : "一致する棋譜がありません";
    default: {
      const never: never = health;
      return never;
    }
  }
}

export default function PositionSearchHitList({
  hits,
  activeIndex,
  onActiveIndexChange,
  onAccept,
  isSearching,
  error,
  resolveAbsPath,
  hasQuery,
  indexHealth,
  sessionStale,
}: Props) {
  const { config } = useAppConfig();

  const rowHeight = useDynamicRowHeight({ defaultRowHeight: 72 });

  const rootDir = config?.root_dir ?? null;
  const currentAbs = useLoadedKifuPath();

  const relPathOf = useMemo(() => {
    const rels = new Map<string, string>();
    return (absPath: string) => {
      let rel = rels.get(absPath);
      if (rel === undefined) {
        rel = toRelPath(absPath, rootDir);
        rels.set(absPath, rel);
      }
      return rel;
    };
  }, [rootDir]);

  const rowProps = useMemo<HitRowProps>(
    () => ({
      hits,
      activeIndex,
      currentAbs,
      relPathOf,
      resolveAbsPath,
      onActiveIndexChange,
      onAccept,
    }),
    [hits, activeIndex, currentAbs, relPathOf, resolveAbsPath, onActiveIndexChange, onAccept],
  );

  if (hits.length === 0) {
    return (
      <section className="pos-search__results" aria-label="検索結果">
        <div
          className={["pos-search__empty", error ? "pos-search__empty--error" : ""].join(" ")}
          role="status"
          aria-live="polite"
        >
          {!hasQuery
            ? "検索する局面がありません"
            : isSearching
              ? "検索中…"
              : error
                ? `検索に失敗しました: ${error}`
                : emptyReason(indexHealth, sessionStale)}
        </div>
      </section>
    );
  }

  return (
    <section className="pos-search__results" aria-label="検索結果">
      {error && (
        <div className="pos-search__notice" role="status" aria-live="polite">
          途中で失敗したので、これで全部とは限りません: {error}
        </div>
      )}

      <VirtualList<HitRowProps>
        className="pos-search__listVirtual"
        role="listbox"
        aria-label="検索結果"
        tabIndex={-1}
        rowCount={hits.length}
        rowHeight={rowHeight}
        rowComponent={VirtualHitRow}
        rowProps={rowProps}
        followIndex={activeIndex}
        followAlign="auto"
        followBehavior="instant"
        overscanCount={8}
      />
    </section>
  );
}
