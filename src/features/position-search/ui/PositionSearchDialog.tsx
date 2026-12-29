import { useCallback, useRef, type KeyboardEvent } from "react";

import { useFileTree } from "@/entities/file-tree";
import { useLoadedKifuPath } from "@/entities/game";
import { useCommandHandlers } from "@/entities/keybinding";
import PositionPreviewPane from "@/entities/position/ui/PositionPreviewPane";
import { indexHealth, usePositionSearch, type PositionHit } from "@/entities/search";
import { isUnmodified } from "@/shared/lib/keyEvent";
import Modal from "@/shared/ui/Modal";
import InlineNotice from "@/shared/ui/notification/InlineNotice";

import { REFUSALS } from "@/features/position-search/lib/hitRefusals";
import { progressText } from "@/features/position-search/lib/searchWords";
import { useHitSelection } from "@/features/position-search/model/useHitSelection";
import { useOrderedPositionHits } from "@/features/position-search/model/useOrderedPositionHits";
import type { StartNavigationToHit } from "@/features/position-search/model/usePositionHitNavigation";
import { useSearchedPosition } from "@/features/position-search/model/useSearchedPosition";
import { useSearchSession } from "@/features/position-search/model/useSearchSession";
import PositionSearchContinuation from "@/features/position-search/ui/PositionSearchContinuation";
import PositionSearchDestinationCard from "@/features/position-search/ui/PositionSearchDestinationCard";
import PositionSearchHitList from "@/features/position-search/ui/PositionSearchHitList";
import PositionSearchModalHeader from "@/features/position-search/ui/PositionSearchModalHeader";
import PositionSearchStatusBar from "@/features/position-search/ui/PositionSearchStatusBar";

import "@/features/position-search/ui/PositionSearchModal.scss";

const CONTINUATION_PLY = 5;

type Props = {
  /** 検索する局面。`undefined` の場合は、盤に表示している局面を検索する */
  urlSfen: string | undefined;
  startNavigationToHit: StartNavigationToHit;
  onClose: () => void;
  /** ヒットへの移動を開始した時点で呼び出す。参照が変わらない関数を渡す */
  onOpened: () => void;
};

export default function PositionSearchDialog({
  urlSfen,
  startNavigationToHit,
  onClose,
  onOpened,
}: Props) {
  const rootRef = useRef<HTMLElement>(null);
  const loadedAbsPath = useLoadedKifuPath();
  const { watchStatus } = useFileTree();
  const { state, resolveHitAbsPath } = usePositionSearch();
  const health = indexHealth(state.index);

  const { queryKey, previewData } = useSearchedPosition(urlSfen);
  const session = useSearchSession(queryKey);
  const { isSearching, error, isStale } = session;

  const hits = useOrderedPositionHits(session.hits, resolveHitAbsPath, loadedAbsPath);
  const { activeIndex, activeHit, nextHit, refusal, selectIndex, step, refuse } = useHitSelection(
    hits,
    queryKey,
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
    rootRef,
  );

  const actionForKey = (key: string): (() => void) | undefined => {
    switch (key) {
      case "Enter":
        return () => activeHit && accept(activeHit);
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
    const action = actionForKey(e.key);
    if (!action) return;
    e.preventDefault();
    action();
  };

  return (
    <Modal
      onClose={onClose}
      label="局面検索"
      variant="workspace"
      size="xl"
      scroll="none"
      closeOnEsc
      closeOnOverlay
      showCloseButton={false}
    >
      <section className="pos-search" ref={rootRef} onKeyDown={handleKeyDown} aria-label="局面検索">
        <PositionSearchModalHeader isSearching={isSearching} title="局面検索" />

        <main className="pos-search__main" aria-label="検索とプレビュー">
          <section className="pos-search__left" aria-label="検索状態">
            <PositionSearchStatusBar
              hitsCount={hits.length}
              statusText={progressText(session)}
              indexHealth={health}
              sessionStale={isStale}
              watchLost={watchStatus === "lost"}
              error={error}
            />

            {refusal && <InlineNotice {...REFUSALS[refusal]} />}

            <PositionSearchHitList
              hits={hits}
              activeIndex={activeIndex}
              onActiveIndexChange={selectIndex}
              onAccept={accept}
              isSearching={isSearching}
              error={error}
              resolveAbsPath={resolveHitAbsPath}
              hasQuery={queryKey !== null}
              indexHealth={health}
              sessionStale={isStale}
            />
          </section>

          <aside className="pos-search__right" aria-label="局面プレビュー">
            <h3 className="pos-search__paneTitle">{urlSfen ? "検索対象の局面" : "現在の局面"}</h3>
            <div className="pos-search__preview">
              <PositionPreviewPane previewData={previewData} />
            </div>

            <PositionSearchContinuation
              activeHit={activeHit}
              prefetchAbsPath={nextHit && resolveHitAbsPath(nextHit)}
              resolveAbsPath={resolveHitAbsPath}
              ply={CONTINUATION_PLY}
            />

            <PositionSearchDestinationCard
              currentAbsPath={loadedAbsPath}
              destAbsPath={activeHit && resolveHitAbsPath(activeHit)}
            />
          </aside>
        </main>
      </section>
    </Modal>
  );
}
