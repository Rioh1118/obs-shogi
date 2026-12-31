import { useCallback, useMemo, useRef, type KeyboardEvent } from "react";
import { editNotSavedNotice, useGame, type KifuView, type StreamRow } from "@/entities/game";
import { MAIN_LINE, neighborBranchIndex, type BranchIndex } from "@/entities/kifu/model/branch";
import { cursorKey, descendTo, plannedCursorFrom, ROOT_CURSOR } from "@/entities/kifu/model/cursor";
import KifuCommentNote from "@/features/kifu-comment-note/ui/KifuCommentNote";
import { kifuListMarker } from "@/features/kifu-navigation-keys";
import { opensRowMenu } from "@/shared/lib/menuKeys";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";
import {
  branchDeletionAt,
  deletionTitle,
  deletionWarning,
} from "@/widgets/kifu-stream/lib/branchDeletion";
import {
  branchIndexFromRow,
  resolveForkSelection,
} from "@/widgets/kifu-stream/lib/cursorSelection";
import { kifuRowId } from "@/widgets/kifu-stream/lib/rowId";
import { useBranchDeleteConfirm } from "@/widgets/kifu-stream/model/useBranchDeleteConfirm";
import { useListFocus } from "@/widgets/kifu-stream/model/useListFocus";
import { useOpenFace, type OpenFace } from "@/widgets/kifu-stream/model/useOpenFace";
import { usePointedRow } from "@/widgets/kifu-stream/model/usePointedRow";
import { useRowReveal } from "@/widgets/kifu-stream/model/useRowReveal";
import KifuForkMenu from "@/widgets/kifu-stream/ui/KifuForkMenu";
import KifuMoveActions from "@/widgets/kifu-stream/ui/KifuMoveActions";
import KifuMoveCard from "@/widgets/kifu-stream/ui/KifuMoveCard";
import "@/widgets/kifu-stream/ui/KifuStreamList.scss";

type FaceOf<K extends OpenFace["kind"]> = Extract<OpenFace, { kind: K }>;

/** フォーカスがどこにもないか、付箋の中にあるかどうかを返す。 */
function isFocusLeftToNote(): boolean {
  const focused = document.activeElement;
  if (!focused || focused === document.body) return true;
  return focused.closest('[role="dialog"][aria-modal="false"]') !== null;
}

function KifuStream({ kifu }: { kifu: KifuView }) {
  const { state, view, goToIndex, applyCursor, deleteBranch, swapBranches, isHiddenCommentLine } =
    useGame();
  const { notify } = useNotify();
  const { boardSeq, branchPlan, isLoading } = state;
  const { currentTesuu, totalMoves } = view;
  const positionKey = `${boardSeq}/${state.cursor?.tesuuPointer ?? ""}`;

  const listRef = useRef<HTMLDivElement>(null);
  const { focusList, settleFocus, returnFocus } = useListFocus(listRef, currentTesuu);
  const { revealRowUnlessScrolling, revealHiddenRow } = useRowReveal(
    listRef,
    currentTesuu,
    positionKey,
  );
  const clearPointedRow = usePointedRow(positionKey);
  const { face, openFace, toggleMenu, closeFace } = useOpenFace(boardSeq);
  const { pendingDelete, isDeleting, requestDelete, confirmDelete, cancelDelete } =
    useBranchDeleteConfirm(deleteBranch, boardSeq);

  // TODO(#277): 盤で再生できない指し手を含む棋譜でも、再生できる行を表示する
  const rows = useMemo(
    () => kifu.streamRows(branchPlan, isHiddenCommentLine),
    [kifu, branchPlan, isHiddenCommentLine],
  );

  const hasCursor = state.cursor !== null;
  const planFromStart = useMemo(
    () => (hasCursor ? plannedCursorFrom(ROOT_CURSOR, branchPlan) : null),
    [hasCursor, branchPlan],
  );

  const comment = face?.kind === "comment" ? face : null;
  const commentTarget = comment && {
    cursor: comment.cursor,
    boardSeq,
    anchorEl: comment.anchorEl.closest<HTMLElement>(".kifu-row") ?? comment.anchorEl,
  };
  const faceRow = face && face.kind !== "comment" ? rows.find((r) => r.te === face.te) : undefined;

  const isCommentOpenAt = (row: StreamRow) =>
    comment?.cursor.tesuu === row.te &&
    cursorKey(comment.cursor) ===
      cursorKey(descendTo(planFromStart, row.te, row.selectedForkIndex));

  const goToRow = useCallback(
    (te: number) => {
      closeFace("fork", "move");
      goToIndex(te);
    },
    [closeFace, goToIndex],
  );

  const toggleForkMenu = useCallback(
    (te: number, anchorEl: HTMLButtonElement) => toggleMenu({ kind: "fork", te, anchorEl }),
    [toggleMenu],
  );

  const toggleMoveMenu = useCallback(
    (te: number, at: { x: number; y: number }) => {
      if (!isLoading) toggleMenu({ kind: "move", te, at });
    },
    [isLoading, toggleMenu],
  );

  const openComment = useCallback(
    (row: StreamRow, anchorEl: HTMLButtonElement) => {
      if (!planFromStart) return;
      const cursor = descendTo(planFromStart, row.te, row.selectedForkIndex);
      openFace({ kind: "comment", cursor, anchorEl });
    },
    [planFromStart, openFace],
  );

  const closeForkMenuAndReturn = ({ te, anchorEl }: FaceOf<"fork">) => {
    closeFace("fork");
    requestAnimationFrame(() => {
      returnFocus(anchorEl);
      revealRowUnlessScrolling(te);
    });
  };

  const closeMoveMenuAndReturn = () => {
    closeFace("move");
    focusList();
  };

  const closeComment = () => {
    if (comment && isFocusLeftToNote()) {
      returnFocus(comment.anchorEl);
      revealHiddenRow(comment.cursor.tesuu);
    }
    closeFace("comment");
  };

  const selectFork = (fork: FaceOf<"fork">, forkIndex: number | null) => {
    closeForkMenuAndReturn(fork);
    if (!planFromStart) return;

    const next = resolveForkSelection(planFromStart, fork.te, forkIndex);
    if (next.kind === "goToIndex") goToIndex(next.te);
    else applyCursor(next.cursor);
  };

  const swapFork = async (row: StreamRow, target: BranchIndex, dir: "up" | "down") => {
    const neighbor = neighborBranchIndex(target, dir);
    if (neighbor < MAIN_LINE) return;

    const query = { te: row.te, forkPointers: row.branchForkPointers, a: target, b: neighbor };
    const swapped = await swapBranches(query);
    if (swapped.success) return;
    notify(editNotSavedNotice("変化の順序を変更できませんでした", swapped.error));
  };

  const askToDelete = (row: StreamRow, target: BranchIndex) => {
    closeFace("fork", "move");
    focusList();
    requestDelete(branchDeletionAt(kifu, row, target));
  };

  // macOS の Tauri は Shift+F10 で、Playwright の WebKit は Shift+F10 とメニューキーで、
  // `contextmenu` イベントが発生しない
  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || !opensRowMenu(e) || isLoading) return;

    const row = e.currentTarget.querySelector(`#${kifuRowId(currentTesuu)}`);
    if (!row) return;

    e.preventDefault();
    const { left, bottom } = row.getBoundingClientRect();
    toggleMoveMenu(currentTesuu, { x: left, y: bottom });
  };

  const handleKeyUp = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Tab") revealHiddenRow(currentTesuu);
  };

  return (
    <div className="kifu">
      <div className="kifu__status">
        <h2 className="kifu__current">{currentTesuu === 0 ? "開始局面" : `${currentTesuu}手目`}</h2>
        <span className="kifu__total">/ {totalMoves}手</span>
      </div>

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
        {rows.map((row) => (
          <KifuMoveCard
            key={row.te}
            row={row}
            isActive={row.te === currentTesuu}
            isForkMenuOpen={face?.kind === "fork" && face.te === row.te}
            isCommentOpen={isCommentOpenAt(row)}
            onGoTo={goToRow}
            onToggleForkMenu={toggleForkMenu}
            onOpenComment={openComment}
            onToggleMoveMenu={toggleMoveMenu}
          />
        ))}
      </div>

      {face?.kind === "fork" && faceRow && faceRow.forkCount > 0 && (
        <KifuForkMenu
          key={face.te}
          row={faceRow}
          anchorEl={face.anchorEl}
          busy={isLoading}
          onSelect={(forkIndex) => selectFork(face, forkIndex)}
          onSwap={(target, dir) => void swapFork(faceRow, target, dir)}
          onDelete={(target) => askToDelete(faceRow, target)}
          onEscape={() => closeForkMenuAndReturn(face)}
          onPressOutside={() => closeFace("fork")}
        />
      )}

      {face?.kind === "move" && faceRow && (
        <KifuMoveActions
          key={face.te}
          te={face.te}
          at={face.at}
          busy={isLoading}
          onDelete={() => askToDelete(faceRow, branchIndexFromRow(faceRow))}
          onClose={() => closeFace("move")}
          onCloseByKey={closeMoveMenuAndReturn}
        />
      )}

      <KifuCommentNote target={commentTarget} onClose={closeComment} />

      {pendingDelete && (
        <ConfirmDialog
          title={deletionTitle(pendingDelete)}
          subtitle={deletionWarning(pendingDelete)}
          error={pendingDelete.error}
          isLoading={isDeleting}
          onConfirm={() => void confirmDelete()}
          onCancel={cancelDelete}
        />
      )}
    </div>
  );
}

export default function KifuStreamList() {
  const { kifu } = useGame().view;

  if (!kifu) {
    return (
      <div className="kifu">
        <div className="kifu__empty">棋譜ファイルを選択してください</div>
      </div>
    );
  }
  return <KifuStream kifu={kifu} />;
}
