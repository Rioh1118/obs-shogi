import { useCallback, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useURLParams } from "@/shared/lib/router/useURLParams";

import Modal from "@/shared/ui/Modal";
import InlineNotice from "@/shared/ui/notification/InlineNotice";
import { usePositionHitNavigation } from "@/features/position-search/model/usePositionHitNavigation";
import { REFUSALS, type RefusalReason } from "@/features/position-search/lib/hitRefusals";

import PositionSearchModalHeader from "@/features/position-search/ui/PositionSearchModalHeader";
import PositionSearchHitList from "@/features/position-search/ui/PositionSearchHitList";

import "@/features/position-search/ui/PositionSearchModal.scss";

import { buildPreviewDataFromSfen } from "@/entities/position/lib/buildPreviewDataFromSfen";
import PositionPreviewPane from "@/entities/position/ui/PositionPreviewPane";
import PositionSearchStatusBar from "@/features/position-search/ui/PositionSearchStatusBar";
import PositionSearchDestinationCard from "@/features/position-search/ui/PositionSearchDestinationCard";
import { hitKey } from "@/features/position-search/lib/hitKey";
import { useOrderedPositionHits } from "@/features/position-search/model/useOrderedPositionHits";
import { useSearchSession } from "@/features/position-search/model/useSearchSession";
import { useGame } from "@/entities/game";
import { useCommandHandlers } from "@/entities/keybinding";
import { isUnmodified } from "@/shared/lib/keyEvent";
import { indexHealth, usePositionSearch, type PositionHit } from "@/entities/search";
import { useFileTree } from "@/entities/file-tree";
import PositionSearchContinuation from "@/features/position-search/ui/PositionSearchContinuation";

export default function PositionSearchModal() {
  const { params, closeModal } = useURLParams();
  const isOpen = params.modal === "position-search";
  const rootRef = useRef<HTMLElement>(null);

  const { state: gameState, view: gameView } = useGame();
  const { pieces, currentTurn } = gameView;
  const currentSfen = gameView.currentSfen;

  const { state, resolveHitAbsPath } = usePositionSearch();

  const { startNavigationToHit } = usePositionHitNavigation();

  const [selectedHit, setSelectedHit] = useState<PositionHit | null>(null);
  const [refusedHit, setRefusedHit] = useState<{
    key: string;
    reason: RefusalReason;
  } | null>(null);

  const forgetSelection = useCallback(() => {
    setSelectedHit(null);
    setRefusedHit(null);
  }, []);

  const queryKey = params.sfen ?? currentSfen ?? null;
  const { hits, isSearching, isDone, error, isStale } = useSearchSession({
    queryKey,
    isOpen,
    onReset: forgetSelection,
  });

  const health = indexHealth(state.index);
  const { watchStatus } = useFileTree();

  const statusText = (() => {
    if (isSearching) return "検索中…";
    if (error) return "エラー";
    if (isDone) return "完了";
    return "待機中";
  })();

  const previewData = useMemo(() => {
    if (!isOpen) return null;

    if (params.sfen) {
      return buildPreviewDataFromSfen(params.sfen);
    }

    if (gameView.trial) {
      return gameView.currentSfen ? buildPreviewDataFromSfen(gameView.currentSfen) : null;
    }

    const cursor = gameState.cursor;
    if (!pieces || !cursor) return null;
    return { ...pieces, tesuu: cursor.tesuu, turn: currentTurn, nodeId: cursor.tesuuPointer };
  }, [
    isOpen,
    params.sfen,
    pieces,
    currentTurn,
    gameState.cursor,
    gameView.trial,
    gameView.currentSfen,
  ]);

  const orderedHits = useOrderedPositionHits(
    hits,
    resolveHitAbsPath,
    gameState.loadedAbsPath ?? null,
  );

  const activeIndex = useMemo(() => {
    if (!selectedHit) return 0;
    const i = orderedHits.indexOf(selectedHit);
    return i >= 0 ? i : 0;
  }, [orderedHits, selectedHit]);

  const activeHit = orderedHits[activeIndex];

  const moveDirRef = useRef<1 | -1>(1);

  const selectIndex = useCallback(
    (next: number) => {
      if (next !== activeIndex) moveDirRef.current = next > activeIndex ? 1 : -1;
      setSelectedHit(orderedHits[next] ?? null);
    },
    [orderedHits, activeIndex],
  );

  const accept = useCallback(
    (hit: PositionHit) => {
      setSelectedHit(hit);

      const absPath = resolveHitAbsPath(hit);
      if (!absPath) {
        setRefusedHit({ key: hitKey(hit), reason: "no-path" });
        return;
      }
      const outcome = startNavigationToHit(absPath, hit.cursor);
      if (outcome !== "started") {
        setRefusedHit({ key: hitKey(hit), reason: outcome });
        return;
      }
      closeModal({ skipReturn: true });
    },
    [closeModal, resolveHitAbsPath, startNavigationToHit],
  );

  const selectNext = () =>
    selectIndex(Math.min(activeIndex + 1, Math.max(0, orderedHits.length - 1)));
  const selectPrevious = () => selectIndex(Math.max(activeIndex - 1, 0));

  useCommandHandlers(
    "positionSearch",
    {
      "positionSearch.nextHit": { run: selectNext },
      "positionSearch.previousHit": { run: selectPrevious },
    },
    rootRef,
  );

  const onKeyDown = (e: KeyboardEvent) => {
    if (!isUnmodified(e)) return;
    if (e.key === "Enter") {
      e.preventDefault();
      if (activeHit) accept(activeHit);
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      selectNext();
      return;
    }

    if (e.key === "ArrowUp") {
      e.preventDefault();
      selectPrevious();
      return;
    }
  };

  if (!isOpen) return null;

  const destAbsPath = activeHit ? resolveHitAbsPath(activeHit) : null;

  const prefetchHit = orderedHits[activeIndex + moveDirRef.current];
  const prefetchAbsPath = prefetchHit ? resolveHitAbsPath(prefetchHit) : null;
  const refusal =
    activeHit && refusedHit?.key === hitKey(activeHit) ? REFUSALS[refusedHit.reason] : null;

  return (
    <Modal
      onClose={closeModal}
      label="局面検索"
      variant="workspace"
      size="xl"
      scroll="none"
      closeOnEsc
      closeOnOverlay
      showCloseButton={false}
    >
      <section className="pos-search" ref={rootRef} onKeyDown={onKeyDown} aria-label="局面検索">
        <PositionSearchModalHeader isSearching={isSearching} title="局面検索" />

        <main className="pos-search__main" aria-label="検索とプレビュー">
          <section className="pos-search__left" aria-label="検索状態">
            <PositionSearchStatusBar
              hitsCount={hits.length}
              statusText={statusText}
              indexHealth={health}
              sessionStale={isStale}
              watchLost={watchStatus === "lost"}
              error={error}
            />

            {refusal && (
              <InlineNotice tier={refusal.tier} title={refusal.title} body={refusal.body} />
            )}

            <PositionSearchHitList
              hits={orderedHits}
              activeIndex={activeIndex}
              onActiveIndexChange={selectIndex}
              onAccept={accept}
              isSearching={isSearching}
              error={error}
              resolveAbsPath={resolveHitAbsPath}
              hasQuery={queryKey != null}
              indexHealth={health}
              sessionStale={isStale}
            />
          </section>

          <aside className="pos-search__right" aria-label="局面プレビュー">
            <h3 className="pos-search__paneTitle">
              {params.sfen ? "検索対象の局面" : "現在の局面"}
            </h3>
            <div className="pos-search__preview">
              <PositionPreviewPane previewData={previewData} />
            </div>

            <PositionSearchContinuation
              activeHit={activeHit ?? null}
              prefetchAbsPath={prefetchAbsPath}
              resolveAbsPath={resolveHitAbsPath}
              ply={5}
            />

            <PositionSearchDestinationCard
              currentAbsPath={gameState.loadedAbsPath ?? null}
              destAbsPath={destAbsPath}
            />
          </aside>
        </main>
      </section>
    </Modal>
  );
}
