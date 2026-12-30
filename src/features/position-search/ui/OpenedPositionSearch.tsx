import { useCallback, useRef, type KeyboardEvent } from "react";
import { useCommandHandlers } from "@/entities/keybinding";
import { useFileTree } from "@/entities/file-tree";
import { useLoadedKifuPath } from "@/entities/game";
import { indexHealth, usePositionSearch, type PositionHit } from "@/entities/search";
import { REFUSALS } from "@/features/position-search/lib/hitRefusals";
import { indexNote } from "@/features/position-search/lib/searchWords";
import { useContinuation } from "@/features/position-search/model/useContinuation";
import { useHitSelection } from "@/features/position-search/model/useHitSelection";
import { useOrderedPositionHits } from "@/features/position-search/model/useOrderedPositionHits";
import type { StartNavigationToHit } from "@/features/position-search/model/usePositionHitNavigation";
import { useSearchedPosition } from "@/features/position-search/model/useSearchedPosition";
import { useSearchSession } from "@/features/position-search/model/useSearchSession";
import PositionSearchHitList from "@/features/position-search/ui/PositionSearchHitList";
import PositionSearchNotes from "@/features/position-search/ui/PositionSearchNotes";
import { isUnmodified } from "@/shared/lib/keyEvent";
import Button from "@/shared/ui/Button/Button";
import InlineNotice from "@/shared/ui/notification/InlineNotice";
import { SidePanel } from "@/shared/ui/side-panel/SidePanel";
import "@/features/position-search/ui/PositionSearch.scss";

const CONTINUATION_PLY = 5;

type Props = {
  /** 検索する局面。`undefined` の場合は、パネルを開いた時点の盤の局面を検索する */
  urlSfen: string | undefined;
  startNavigationToHit: StartNavigationToHit;
  onClose: () => void;
  /** ヒットへの移動を開始した時点で呼び出す。参照が変わらない関数を渡す */
  onOpened: () => void;
};

/** Enter キーで、フォーカスがあるボタン（「閉じる」など）を実行する場合に真を返す */
function isOnOtherButton(target: EventTarget): boolean {
  return target instanceof Element && target.closest('button:not([role="option"])') !== null;
}

export default function OpenedPositionSearch({
  urlSfen,
  startNavigationToHit,
  onClose,
  onOpened,
}: Props) {
  const panelRef = useRef<HTMLElement>(null);
  const loadedAbsPath = useLoadedKifuPath();
  const { watchStatus } = useFileTree();
  const { state, resolveHitAbsPath } = usePositionSearch();
  const health = indexHealth(state.index);

  const { queryKey, name, hasBoardMoved, searchBoard } = useSearchedPosition(urlSfen);
  const session = useSearchSession(queryKey);
  const { isSearching, error, isStale } = session;

  const hits = useOrderedPositionHits(session.hits, resolveHitAbsPath, loadedAbsPath);
  const { activeIndex, activeHit, nextHit, refusal, selectIndex, step, refuse } = useHitSelection(
    hits,
    queryKey,
  );
  const continuation = useContinuation(
    activeHit,
    activeHit && resolveHitAbsPath(activeHit),
    nextHit && resolveHitAbsPath(nextHit),
    CONTINUATION_PLY,
  );

  const accept = useCallback(
    (hit: PositionHit) => {
      const absPath = resolveHitAbsPath(hit);
      const outcome = absPath ? startNavigationToHit(absPath, hit.cursor) : "no-path";
      if (outcome === "started") onOpened();
      else refuse(hit, outcome);
    },
    [resolveHitAbsPath, startNavigationToHit, onOpened, refuse],
  );

  useCommandHandlers(
    "positionSearch",
    {
      "positionSearch.nextHit": { run: () => step(1) },
      "positionSearch.previousHit": { run: () => step(-1) },
    },
    panelRef,
  );

  const actionForKey = (e: KeyboardEvent): (() => void) | undefined => {
    switch (e.key) {
      case "Enter":
        return isOnOtherButton(e.target) ? undefined : () => activeHit && accept(activeHit);
      case "ArrowDown":
        return () => step(1);
      case "ArrowUp":
        return () => step(-1);
      default:
        return undefined;
    }
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (!isUnmodified(e)) return;
    const action = actionForKey(e);
    if (!action) return;
    e.preventDefault();
    action();
  };

  /** 押したボタンは DOM からなくなるので、フォーカスをパネルに移動してから検索する */
  const searchAgain = (search: () => void) => {
    panelRef.current?.focus({ preventScroll: true });
    search();
  };

  const hasHits = hits.length > 0;

  return (
    <SidePanel
      title="局面検索"
      subtitle={name}
      aside={hasHits && `${hits.length.toLocaleString()}件`}
      footStart={isSearching && hasHits && "検索しています"}
      actions={
        <>
          <Button onClick={onClose}>閉じる</Button>
          <Button
            tone="primary"
            disabled={!activeHit}
            onClick={() => activeHit && accept(activeHit)}
          >
            開く
          </Button>
        </>
      }
      onClose={onClose}
      onKeyDown={handleKeyDown}
      panelRef={panelRef}
    >
      <PositionSearchNotes
        hasBoardMoved={hasBoardMoved}
        onSearchBoard={() => searchAgain(searchBoard)}
        error={error}
        hasHits={hasHits}
        onRetry={() => searchAgain(session.retry)}
        indexNote={indexNote(health, isStale)}
        watchLost={watchStatus === "lost"}
      />

      {refusal && (
        <div className="pos-search__refusal">
          <InlineNotice {...REFUSALS[refusal]} />
        </div>
      )}

      <PositionSearchHitList
        hits={hits}
        activeIndex={activeIndex}
        continuation={continuation}
        onActiveIndexChange={selectIndex}
        onAccept={accept}
        isSearching={isSearching}
        error={error}
        resolveAbsPath={resolveHitAbsPath}
        hasQuery={queryKey !== null}
        indexHealth={health}
        sessionStale={isStale}
      />
    </SidePanel>
  );
}
