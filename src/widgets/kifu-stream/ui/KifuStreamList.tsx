import { useOverlayLayer } from "@/shared/lib/overlayStack";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import { opensRowMenu } from "@/shared/lib/menuKeys";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import "@/widgets/kifu-stream/ui/KifuStreamList.scss";
import KifuMoveActions from "@/widgets/kifu-stream/ui/KifuMoveActions";
import { useGame } from "@/entities/game";
import { kifuListMarker } from "@/features/kifu-navigation-keys";
import {
  cursorKey,
  descendTo,
  plannedCursorFrom,
  ROOT_CURSOR,
  type CursorPath,
  type ForkPointer,
} from "@/entities/kifu/model/cursor";
import {
  branchLabel,
  forkIndexOrNull,
  neighborBranchIndex,
  MAIN_LINE,
  type BranchIndex,
  type DeleteQuery,
  type SwapQuery,
} from "@/entities/kifu/model/branch";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";
import KifuMoveCard from "@/widgets/kifu-stream/ui/KifuMoveCard";
import type { StreamRow } from "@/entities/game";
import {
  branchIndexFromRow,
  resolveForkSelection,
} from "@/widgets/kifu-stream/lib/cursorSelection";
import { scrollToRowSafeZone } from "@/widgets/kifu-stream/lib/scrollToRowSafeZone";
import { kifuRowId } from "@/widgets/kifu-stream/lib/rowId";
import {
  useBranchDeleteConfirm,
  type PendingDelete,
} from "@/widgets/kifu-stream/model/useBranchDeleteConfirm";
import { useListFocus } from "@/widgets/kifu-stream/model/useListFocus";
import { usePointedRow } from "@/widgets/kifu-stream/model/usePointedRow";
import KifuCommentNote from "@/features/kifu-comment-note/ui/KifuCommentNote";

const RECENT_SCROLL_MS = 120;

const NOTE = '[role="dialog"][aria-modal="false"]';

type OpenFace =
  | { kind: "fork"; te: number; anchorEl: HTMLButtonElement }
  | { kind: "move"; te: number; anchorRect: DOMRect }
  | {
      kind: "comment";
      cursor: CursorPath;
      anchorEl: HTMLButtonElement;
      boardSeq: number;
    };

function describeDelete(pending: PendingDelete): string {
  const what = pending.firstMove ? `${pending.firstMove} から先` : pending.label;
  const size = pending.moveCount === null ? "手数は数えられませんでした" : `${pending.moveCount}手`;
  return `${what}（${size}）が削除されます。この操作は取り消せません。棋譜ファイルもすぐ書き換わります。`;
}

function rowUnit(list: HTMLElement): number {
  const heights = [list.firstElementChild, list.lastElementChild].map((el) =>
    el instanceof HTMLElement ? el.offsetHeight : 0,
  );
  return Math.max(1, Math.min(...heights));
}

function rowOf(button: HTMLElement): HTMLElement {
  return button.closest<HTMLElement>(".kifu-row") ?? button;
}

export default function KifuStreamList() {
  const { state, view, goToIndex, applyCursor, deleteBranch, swapBranches, isHiddenCommentLine } =
    useGame();
  const { pendingDelete, isDeleting, requestDelete, confirmDelete, cancelDelete } =
    useBranchDeleteConfirm(deleteBranch, state.boardSeq);

  const listRef = useRef<HTMLDivElement | null>(null);
  const lastScrollAtRef = useRef<number>(0);

  const [openFace, setOpenFace] = useState<OpenFace | null>(null);
  const openFork = openFace?.kind === "fork" ? openFace : null;
  const openMoveMenu = openFace?.kind === "move" ? openFace : null;
  const openComment = openFace?.kind === "comment" ? openFace : null;
  const isTop = useOverlayLayer(openFork !== null);
  const isMoveMenuTop = useOverlayLayer(openMoveMenu !== null);

  const forkMenuRef = useRef<HTMLDivElement | null>(null);
  const lastAnchorRef = useRef<HTMLButtonElement | null>(null);
  const lastForkTeRef = useRef<number | null>(null);

  const branchPlan = state.branchPlan;
  const hasCursor = state.cursor !== null;
  const planFromStart = useMemo(
    () => (hasCursor ? plannedCursorFrom(ROOT_CURSOR, branchPlan) : null),
    [hasCursor, branchPlan],
  );

  const kifu = view.kifu;

  // TODO(#277): 盤で再生できない指し手を含む棋譜でも、再生できる行を表示する
  const rows = useMemo(() => {
    if (!kifu) return [];
    return kifu.streamRows(branchPlan, isHiddenCommentLine);
  }, [kifu, branchPlan, isHiddenCommentLine]);

  const totalMoves = kifu ? view.totalMoves : 0;
  const currentTesuu = view.currentTesuu;

  const { focusList, settleFocus, returnFocus } = useListFocus(listRef, currentTesuu);
  const clearPointedRow = usePointedRow(`${state.boardSeq}/${state.cursor?.tesuuPointer ?? ""}`);

  const closeFace = useCallback((kind: OpenFace["kind"]) => {
    setOpenFace((prev) => (prev?.kind === kind ? null : prev));
  }, []);

  const closeMoveMenu = useCallback(() => closeFace("move"), [closeFace]);

  const closeMoveMenuAndFocus = useCallback(() => {
    closeMoveMenu();
    focusList();
  }, [closeMoveMenu, focusList]);

  const revealRow = useCallback((te: number, yieldToRecent: boolean) => {
    const scroller = listRef.current;
    const rowEl = scroller?.querySelector<HTMLElement>(`#${kifuRowId(te)}`);
    if (!scroller || !rowEl) return;

    const now = performance.now();
    const dt = now - lastScrollAtRef.current;
    if (yieldToRecent && dt < RECENT_SCROLL_MS) return;
    lastScrollAtRef.current = now;

    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
    scrollToRowSafeZone(
      scroller,
      rowEl,
      reduced || dt < RECENT_SCROLL_MS ? "auto" : "smooth",
      rowUnit(scroller),
    );
  }, []);

  const revealHiddenRow = useCallback(
    (te: number) => {
      const list = listRef.current;
      const rowEl = list?.querySelector<HTMLElement>(`#${kifuRowId(te)}`);
      if (!list || !rowEl) return;

      const box = list.getBoundingClientRect();
      const rect = rowEl.getBoundingClientRect();
      if (rect.top < box.top || rect.bottom > box.bottom) revealRow(te, false);
    },
    [revealRow],
  );

  const closeCommentNote = useCallback(() => {
    const focused = document.activeElement;
    if (openComment && (!focused || focused === document.body || focused.closest(NOTE))) {
      returnFocus(openComment.anchorEl);
      revealHiddenRow(openComment.cursor.tesuu);
    }
    closeFace("comment");
  }, [closeFace, openComment, returnFocus, revealHiddenRow]);

  const closeForkMenu = useCallback(
    (focusAnchor: boolean) => {
      const anchor = lastAnchorRef.current;
      const te = lastForkTeRef.current;
      closeFace("fork");
      if (!focusAnchor) return;

      requestAnimationFrame(() => {
        returnFocus(anchor);

        if (te != null) revealRow(te, true);
      });
    },
    [closeFace, returnFocus, revealRow],
  );

  const closeForkMenuAndFocus = useCallback(() => closeForkMenu(true), [closeForkMenu]);

  const toggleMoveMenu = useCallback((te: number, anchorRect: DOMRect) => {
    setOpenFace((prev) =>
      prev?.kind === "move" && prev.te === te ? null : { kind: "move", te, anchorRect },
    );
  }, []);

  const onSwapBranch = useCallback(
    async (
      te: number,
      branchForkPointers: ForkPointer[],
      branchIndex: BranchIndex,
      dir: "up" | "down",
    ) => {
      const a = branchIndex;
      const b = neighborBranchIndex(branchIndex, dir);
      if (b < MAIN_LINE) return;

      const query: SwapQuery = {
        te,
        forkPointers: branchForkPointers,
        a,
        b,
      };
      // TODO(#277): `swapBranches` の失敗を表示する
      await swapBranches(query); // async-result-ignored: 失敗を表示する位置がない
    },
    [swapBranches],
  );

  const onDeleteBranch = useCallback(
    (te: number, branchForkPointers: ForkPointer[], branchIndex: BranchIndex) => {
      const query: DeleteQuery = {
        te,
        forkPointers: branchForkPointers,
        target: branchIndex,
      };

      const row = rows.find((r) => r.te === te);
      const forkIndex = forkIndexOrNull(branchIndex) ?? undefined;

      let moveCount: number | null = null;
      if (kifu) {
        try {
          moveCount = kifu.movesToDelete(query);
        } catch {
          moveCount = null;
        }
      }

      closeFace("fork");
      closeFace("move");
      focusList();
      requestDelete({
        query,
        label: branchLabel(forkIndex),
        firstMove: (forkIndex === undefined ? row?.mainText : row?.forkTexts[forkIndex]) ?? "",
        moveCount,
      });
    },
    [rows, kifu, closeFace, focusList, requestDelete],
  );

  const onOpenComment = useCallback(
    (row: StreamRow, anchorEl: HTMLButtonElement) => {
      if (!planFromStart) return;

      const cursor = descendTo(planFromStart, row.te, row.selectedForkIndex);

      setOpenFace({ kind: "comment", cursor, anchorEl, boardSeq: state.boardSeq });
    },
    [planFromStart, state.boardSeq],
  );

  const onClickRow = useCallback(
    (te: number) => {
      closeForkMenu(false);
      closeFace("move");
      goToIndex(te);
    },
    [goToIndex, closeForkMenu, closeFace],
  );

  const onToggleForkMenu = useCallback((te: number, anchorEl: HTMLButtonElement) => {
    lastAnchorRef.current = anchorEl;
    lastForkTeRef.current = te;
    setOpenFace((prev) =>
      prev?.kind === "fork" && prev.te === te ? null : { kind: "fork", te, anchorEl },
    );
  }, []);

  const onSelectFork = useCallback(
    (te: number, forkIndex: number | null) => {
      if (!planFromStart) return;

      const next = resolveForkSelection(planFromStart, te, forkIndex);
      closeForkMenu(true);

      if (next.kind === "goToIndex") goToIndex(next.te);
      else applyCursor(next.cursor);
    },
    [planFromStart, applyCursor, goToIndex, closeForkMenu],
  );

  const handleDeleteFromHere = (te: number) => {
    if (te <= 0) return;

    const r = rows.find((x) => x.te === te);
    if (!r) return;

    const branchIndex = branchIndexFromRow(r);
    onDeleteBranch(te, r.branchForkPointers, branchIndex);
  };

  useEffect(() => {
    setOpenFace(null);
  }, [state.boardSeq]);

  useEffect(() => {
    if (!openMoveMenu) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== "Escape" || isImeComposing(e)) return;
      if (!isUnmodified(e) || !isMoveMenuTop()) return;
      e.preventDefault();
      closeMoveMenuAndFocus();
    };

    document.addEventListener("pointerdown", closeMoveMenu);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", closeMoveMenu);
      document.removeEventListener("keydown", onKey);
    };
  }, [openMoveMenu, closeMoveMenu, closeMoveMenuAndFocus, isMoveMenuTop]);

  useEffect(() => {
    if (!openFork) return;

    const onDocPointerDown = (e: PointerEvent) => {
      const path = e.composedPath();
      const menuEl = forkMenuRef.current;
      const anchorEl = openFork.anchorEl;

      if (menuEl && path.includes(menuEl)) return;
      if (anchorEl && path.includes(anchorEl)) return;

      closeForkMenu(false);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== "Escape" || isImeComposing(e)) return;
      if (!isUnmodified(e) || !isTop()) return;
      e.preventDefault();
      closeForkMenu(true);
    };

    document.addEventListener("pointerdown", onDocPointerDown);
    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("pointerdown", onDocPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [openFork, closeForkMenu, isTop]);

  useEffect(() => {
    revealRow(currentTesuu, false);
  }, [state.boardSeq, state.cursor?.tesuuPointer, currentTesuu, revealRow]);

  const revealCurrentIfHidden = useEffectEvent(() => revealHiddenRow(currentTesuu));
  const hasList = kifu != null;
  useEffect(() => {
    const list = listRef.current;
    if (!hasList || !list) return;
    let lastHeight = list.clientHeight;
    const observer = new ResizeObserver(() => {
      if (list.clientHeight === lastHeight) return;
      lastHeight = list.clientHeight;
      revealCurrentIfHidden();
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [hasList]);

  const handleKeyUp = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Tab") revealHiddenRow(currentTesuu);
  };

  // macOS の Tauri は Shift+F10 で、Playwright の WebKit は Shift+F10 とメニューキーで、
  // `contextmenu` イベントが発生しない
  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || !opensRowMenu(e) || state.isLoading) return;

    const rowEl = e.currentTarget.querySelector(`#${kifuRowId(currentTesuu)}`);
    if (!rowEl) return;

    e.preventDefault();
    toggleMoveMenu(currentTesuu, rowEl.getBoundingClientRect());
  };

  if (!kifu) {
    return (
      <div className="kifu">
        <div className="kifu__empty">棋譜ファイルを選択してください</div>
      </div>
    );
  }

  return (
    <div className="kifu">
      <div className="kifu__status">
        <span className="kifu__statusText">
          手数 <strong>{currentTesuu}</strong>/{totalMoves}
        </span>
      </div>

      <KifuMoveActions
        open={!!openMoveMenu}
        busy={state.isLoading}
        te={openMoveMenu?.te ?? 0}
        anchorRect={openMoveMenu?.anchorRect ?? null}
        onClose={closeMoveMenu}
        onTabOut={closeMoveMenuAndFocus}
        onDeleteFromHere={handleDeleteFromHere}
      />

      <KifuCommentNote
        open={!!openComment}
        cursor={openComment?.cursor ?? null}
        boardSeq={openComment?.boardSeq ?? null}
        anchorEl={openComment && rowOf(openComment.anchorEl)}
        onClose={closeCommentNote}
      />

      {pendingDelete && (
        <ConfirmDialog
          title={`${pendingDelete.query.te}手目の${pendingDelete.label}を削除しますか？`}
          subtitle={describeDelete(pendingDelete)}
          error={pendingDelete.error}
          isLoading={isDeleting}
          onConfirm={() => void confirmDelete()}
          onCancel={cancelDelete}
        />
      )}

      <div
        className="kifu__list"
        ref={listRef}
        {...kifuListMarker}
        role="grid"
        aria-label="棋譜"
        tabIndex={0}
        aria-activedescendant={kifuRowId(currentTesuu)}
        onFocus={settleFocus}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
        onScroll={clearPointedRow}
        onPointerLeave={clearPointedRow}
      >
        {rows.map((r) => {
          const isForkOpen = openFork?.te === r.te;
          const isCommentOpen =
            openComment != null &&
            cursorKey(openComment.cursor) ===
              cursorKey(descendTo(planFromStart, r.te, r.selectedForkIndex));
          const forkAnchorEl = isForkOpen ? openFork?.anchorEl : null;

          return (
            <KifuMoveCard
              key={r.te}
              row={r}
              isActive={r.te === currentTesuu}
              busy={state.isLoading}
              isForkMenuOpen={isForkOpen}
              isCommentOpen={isCommentOpen}
              openForkAnchorEl={forkAnchorEl}
              forkMenuRef={forkMenuRef}
              onClickRow={onClickRow}
              onToggleForkMenu={onToggleForkMenu}
              onSelectFork={onSelectFork}
              onRequestOpenMoveMenu={toggleMoveMenu}
              onRequestCloseForkMenu={closeForkMenuAndFocus}
              onOpenComment={onOpenComment}
              onSwapBranch={onSwapBranch}
              onDeleteBranch={onDeleteBranch}
            />
          );
        })}
      </div>
    </div>
  );
}
