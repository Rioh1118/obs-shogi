import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { SlidersHorizontal } from "lucide-react";

import Button from "@/shared/ui/Button/Button";
import Modal from "@/shared/ui/Modal";
import ModalHead from "@/shared/ui/ModalHead";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { isUnmodified } from "@/shared/lib/keyEvent";
import { useCommandHandlers } from "@/entities/keybinding";
import { useStudyPositions } from "@/entities/study-positions/model/useStudyPositions";
import type { StudyPositionState } from "@/entities/study-positions/model/types";

import {
  computeTagCounts,
  matchesQuery,
  sortPositions,
  topTags,
  type SortKey,
} from "@/features/study-positions-manager/lib/positionFilters";
import { useTurnInfoCache } from "@/features/study-positions-manager/lib/useTurnInfoCache";
import StateTabNav from "@/features/study-positions-manager/ui/StateTabNav";
import ActiveFilterChips from "@/features/study-positions-manager/ui/ActiveFilterChips";
import TagFilterPanel from "@/features/study-positions-manager/ui/TagFilterPanel";
import PositionListItem from "@/features/study-positions-manager/ui/PositionListItem";
import PositionDetail from "@/features/study-positions-manager/ui/PositionDetail";
import SearchBox from "@/features/study-positions-manager/ui/SearchBox";
import SortMenu from "@/features/study-positions-manager/ui/SortMenu";

import "@/features/study-positions-manager/ui/StudyPositionsManagerModal.scss";

export default function StudyPositionsManagerModal() {
  const { params, closeModal, openModal } = useURLParams();
  const isOpen = params.modal === "study-positions";

  const {
    state: { positions },
    deletePosition,
  } = useStudyPositions();
  const getTurnInfo = useTurnInfoCache();

  const [stateFilter, setStateFilter] = useState<StudyPositionState | null>(null);
  const [query, setQuery] = useState("");
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const [sort, setSort] = useState<SortKey>("updatedAt_desc");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showTagPanel, setShowTagPanel] = useState(false);
  const [showSortMenu, setShowSortMenu] = useState(false);

  const listRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLElement>(null);
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);

  const stateCounts = useMemo(() => {
    const counts: Partial<Record<StudyPositionState, number>> = {};
    for (const p of positions) {
      counts[p.state] = (counts[p.state] ?? 0) + 1;
    }
    return counts;
  }, [positions]);

  const stateFiltered = useMemo(
    () => (stateFilter === null ? positions : positions.filter((p) => p.state === stateFilter)),
    [positions, stateFilter],
  );

  const textFiltered = useMemo(
    () => (query ? stateFiltered.filter((p) => matchesQuery(p, query)) : stateFiltered),
    [stateFiltered, query],
  );

  const tagCounts = useMemo(() => computeTagCounts(textFiltered), [textFiltered]);
  const contextualTags = useMemo(() => topTags(tagCounts, 8), [tagCounts]);

  const allTagCounts = useMemo(() => computeTagCounts(positions), [positions]);
  const frequentTags = useMemo(() => topTags(allTagCounts, 8), [allTagCounts]);

  const tagFiltered = useMemo(() => {
    if (tagFilter.length === 0) return textFiltered;
    return textFiltered.filter((p) => tagFilter.every((t) => p.tags.includes(t)));
  }, [textFiltered, tagFilter]);

  const displayPositions = useMemo(() => sortPositions(tagFiltered, sort), [tagFiltered, sort]);

  const selectedIndex = useMemo(() => {
    if (!selectedId) return 0;
    const idx = displayPositions.findIndex((p) => p.id === selectedId);
    return idx >= 0 ? idx : 0;
  }, [displayPositions, selectedId]);

  const selectedPosition = displayPositions[selectedIndex] ?? null;

  const moveSelection = useCallback(
    (delta: number) => {
      const n = displayPositions.length;
      if (n === 0) return;
      const next = Math.max(0, Math.min(n - 1, selectedIndex + delta));
      setSelectedId(displayPositions[next]?.id ?? null);
    },
    [displayPositions, selectedIndex],
  );

  const openSelected = (modal: "position-search" | "study-position-save") => ({
    run: () => {
      if (!selectedPosition) return;
      openModal(modal, { sfen: selectedPosition.sfen, returnTo: "study-positions" });
    },
    canRun: () => selectedPosition !== null,
  });

  useCommandHandlers(
    "studyPositions",
    {
      "studyPositions.next": { run: () => moveSelection(1) },
      "studyPositions.previous": { run: () => moveSelection(-1) },
      "studyPositions.searchPosition": openSelected("position-search"),
      "studyPositions.edit": openSelected("study-position-save"),
    },
    rootRef,
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      const isInInput =
        e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;

      if (isInInput || !isUnmodified(e)) return;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        moveSelection(1);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        moveSelection(-1);
      }
    },
    [moveSelection],
  );

  const handleSearch = useCallback(
    (sfen: string) => {
      openModal("position-search", { sfen, returnTo: "study-positions" });
    },
    [openModal],
  );

  const handleEdit = useCallback(
    (sfen: string) => {
      openModal("study-position-save", { sfen, returnTo: "study-positions" });
    },
    [openModal],
  );

  const handleCreateKifu = useCallback(
    (sfen: string) => {
      openModal("sfen-kifu-create", { sfen, returnTo: "study-positions" });
    },
    [openModal],
  );

  const toggleTag = useCallback((tag: string) => {
    setTagFilter((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  }, []);

  const removeTag = useCallback((tag: string) => {
    setTagFilter((prev) => prev.filter((t) => t !== tag));
  }, []);

  const clearTags = useCallback(() => {
    setTagFilter([]);
  }, []);

  const handleSelectSort = (value: SortKey) => {
    setSort(value);
    setShowSortMenu(false);
  };

  const handleClearFilters = () => {
    setQuery("");
    setTagFilter([]);
    setStateFilter(null);
  };

  useEffect(() => {
    if (displayPositions.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !displayPositions.some((p) => p.id === selectedId)) {
      setSelectedId(displayPositions[0]?.id ?? null);
    }
  }, [displayPositions, selectedId]);

  useLayoutEffect(() => {
    const el = itemRefs.current[selectedIndex];
    if (!el || !listRef.current) return;
    const container = listRef.current;
    const viewTop = container.scrollTop;
    const viewH = container.clientHeight;
    const elTop = el.offsetTop;
    const elH = el.offsetHeight;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
    const behavior = reduced ? "auto" : "smooth";

    if (elTop < viewTop + viewH * 0.15) {
      container.scrollTo({ top: Math.max(0, elTop - viewH * 0.25), behavior });
    } else if (elTop + elH > viewTop + viewH * 0.85) {
      container.scrollTo({ top: elTop + elH - viewH * 0.75, behavior });
    }
  }, [selectedIndex]);

  useEffect(() => {
    if (!isOpen && params.returnTo !== "study-positions") {
      setQuery("");
      setStateFilter(null);
      setTagFilter([]);
      setSort("updatedAt_desc");
      setSelectedId(null);
      setShowTagPanel(false);
      setShowSortMenu(false);
    }
  }, [isOpen, params.returnTo]);

  if (!isOpen) return null;

  const isEmpty = positions.length === 0;
  const isFilterEmpty = !isEmpty && displayPositions.length === 0;

  return (
    <Modal
      onClose={closeModal}
      label="課題局面"
      variant="workspace"
      size="xl"
      scroll="none"
      closeOnEsc
      closeOnOverlay
      showCloseButton
    >
      <section
        className="sp-manager"
        ref={rootRef}
        onKeyDown={handleKeyDown}
        tabIndex={-1}
        data-initial-focus
        aria-label="課題局面"
      >
        <ModalHead title="課題局面" closable />

        <div className="sp-manager__body">
          <div className="sp-manager__left">
            <StateTabNav
              value={stateFilter}
              onChange={setStateFilter}
              counts={stateCounts}
              totalCount={positions.length}
            />

            <div className="sp-manager__tools">
              <div className="sp-manager__searchRow">
                <SearchBox query={query} onChange={setQuery} />
                <button
                  type="button"
                  className={`sp-manager__filterBtn ${tagFilter.length > 0 ? "sp-manager__filterBtn--active" : ""}`}
                  onClick={() => setShowTagPanel((v) => !v)}
                  title="タグで絞り込む"
                  aria-label="タグで絞り込む"
                >
                  <SlidersHorizontal size={14} aria-hidden="true" />
                  {tagFilter.length > 0 && (
                    <span className="sp-manager__filterBadge">{tagFilter.length}</span>
                  )}
                </button>
              </div>

              <ActiveFilterChips tags={tagFilter} onRemoveTag={removeTag} onClearAll={clearTags} />

              {showTagPanel && (
                <TagFilterPanel
                  contextualTags={contextualTags}
                  frequentTags={frequentTags}
                  selectedTags={tagFilter}
                  onToggleTag={toggleTag}
                  onClose={() => setShowTagPanel(false)}
                />
              )}

              <div className="sp-manager__sortRow">
                <SortMenu
                  value={sort}
                  open={showSortMenu}
                  onToggle={() => setShowSortMenu((v) => !v)}
                  onSelect={handleSelectSort}
                />
                <span className="sp-manager__count">
                  {displayPositions.length}件
                  {(query || tagFilter.length > 0) && ` / ${stateFiltered.length}件中`}
                </span>
              </div>
            </div>

            <div
              className="sp-manager__list"
              ref={listRef}
              role="listbox"
              aria-label="課題局面一覧"
            >
              {isEmpty && (
                <div className="sp-manager__empty">
                  <p>{"課題局面がまだ保存されていません"}</p>
                  <p>{"盤の下の「局面を保存」で保存できます"}</p>
                </div>
              )}
              {isFilterEmpty && (
                <div className="sp-manager__empty">
                  <p>{"この条件に一致する局面はありません"}</p>
                  <Button size="sm" onClick={handleClearFilters}>
                    {"条件をクリア"}
                  </Button>
                </div>
              )}
              {displayPositions.map((pos, idx) => {
                const info = getTurnInfo(pos.sfen);
                return (
                  <PositionListItem
                    key={pos.id}
                    ref={(el) => {
                      itemRefs.current[idx] = el;
                    }}
                    position={pos}
                    selected={selectedIndex === idx}
                    onClick={() => setSelectedId(pos.id)}
                    turnShortText={info.turnShortText}
                    tesuu={info.tesuu}
                  />
                );
              })}
            </div>
          </div>

          <div className="sp-manager__right">
            <PositionDetail
              position={selectedPosition}
              onSearch={handleSearch}
              onEdit={handleEdit}
              onCreateKifu={handleCreateKifu}
              onDelete={deletePosition}
            />
          </div>
        </div>
      </section>
    </Modal>
  );
}
