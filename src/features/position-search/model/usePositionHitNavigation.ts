import { useCallback, useEffect, useRef } from "react";

import { useFileTree } from "@/entities/file-tree";
import { useGame } from "@/entities/game";
import { cursorFromLite } from "@/entities/search";
import type { CursorLite } from "@/entities/search";

type PendingNav = {
  absPath: string;
  cursor: CursorLite;
  failedSeq: number;
};

/**
 * ヒットへの移動を開始した結果。
 *
 * - `started`: 移動を開始した。棋譜を読み込めたことは示さない
 * - `not-in-tree`: 棋譜がファイルツリーにない
 * - `tree-unavailable`: ファイルツリーを読み込んでいない
 */
export type NavigationOutcome = "started" | "not-in-tree" | "tree-unavailable";

export type StartNavigationToHit = (absPath: string, cursor: CursorLite) => NavigationOutcome;

/**
 * ヒットの棋譜を開いて、ヒットの局面に移動する関数を返す。
 *
 * 別の棋譜の場合は、盤に読み込んだ後に移動する。読み込みが失敗した場合と、利用者が別の棋譜を選択した場合は、移動を取り消す。
 */
export function usePositionHitNavigation() {
  const { fileTree, selectedNode, selectNodeByAbsPath, kifuError } = useFileTree();
  const { state: gameState, view: gameView, applyCursor } = useGame();

  const hasKifu = gameView.hasKifu;

  const pendingRef = useRef<PendingNav | null>(null);

  const startNavigationToHit: StartNavigationToHit = useCallback(
    (absPath, cursor) => {
      pendingRef.current = { absPath, cursor, failedSeq: gameState.loadFailedSeq };

      if (
        selectedNode &&
        !selectedNode.isDirectory &&
        selectedNode.path === absPath &&
        gameState.loadedAbsPath === absPath &&
        hasKifu
      ) {
        applyCursor(cursorFromLite(cursor));
        pendingRef.current = null;
        return "started";
      }

      if (!fileTree) {
        pendingRef.current = null;
        return "tree-unavailable";
      }

      const forceReopen = gameState.loadedAbsPath !== absPath;

      if (!selectNodeByAbsPath(absPath, { forceReopen })) {
        pendingRef.current = null;
        return "not-in-tree";
      }

      return "started";
    },
    [
      applyCursor,
      fileTree,
      gameState.loadedAbsPath,
      gameState.loadFailedSeq,
      hasKifu,
      selectNodeByAbsPath,
      selectedNode,
    ],
  );

  useEffect(() => {
    const p = pendingRef.current;
    if (!p) return;

    if (selectedNode && !selectedNode.isDirectory && selectedNode.path !== p.absPath) {
      pendingRef.current = null;
      return;
    }
    if (kifuError?.path === p.absPath) {
      pendingRef.current = null;
      return;
    }
    if (gameState.loadFailedAbsPath === p.absPath && gameState.loadFailedSeq !== p.failedSeq) {
      pendingRef.current = null;
      return;
    }

    if (!selectedNode || selectedNode.isDirectory) return;
    if (!hasKifu) return;
    if (gameState.loadedAbsPath !== p.absPath) return;

    applyCursor(cursorFromLite(p.cursor));
    pendingRef.current = null;
  }, [
    applyCursor,
    hasKifu,
    gameState.loadedAbsPath,
    gameState.loadFailedAbsPath,
    gameState.loadFailedSeq,
    kifuError,
    selectedNode,
  ]);

  return { startNavigationToHit };
}
