import type { Color, Kind } from "@/shared/lib/shogi/values";
import { useCallback, useMemo, useReducer, useRef } from "react";
import { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";

import { gameReducer } from "@/entities/game/model/reducer";
import {
  initialGameState,
  type GameAction,
  type GameContextType,
  type GameProviderProps,
  type GameView,
  type KifuLoadFailure,
  type LegalMove,
  type StandardMoveFormat,
} from "@/entities/game/model/types";
import {
  GameContext,
  GamePositionContext,
  LoadedKifuPathContext,
} from "@/entities/game/model/context";

import type { JKFData } from "@/entities/kifu/model/jkf";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";
import {
  ROOT_CURSOR,
  mergeBranchPlan,
  plannedCursorFrom,
  sameForkPointers,
  type BranchPlan,
  type CursorPath,
  type KifuCursor,
} from "@/entities/kifu/model/cursor";
import { legalDropsOf, legalMovesFrom } from "@/shared/lib/shogi/legalMoves";
import {
  advanceToLeafWithPlan,
  advanceWithPlan,
  planByTe,
} from "@/entities/kifu/lib/advanceWithPlan";
import { applyMoveWithBranch } from "@/entities/kifu/lib/applyMoveWithBranch";
import type { BranchEditResult, DeleteQuery, SwapQuery } from "@/entities/kifu/model/branch";
import { deleteBranchInKifu, swapBranchesInKifu } from "@/entities/kifu/lib/branchEdit";
import { buildCursorView, leafTesuuOfPlan } from "@/entities/game/lib/cursorView";
import {
  moveRow,
  passTurnFrom,
  rearrangedTo,
  pushTrialRow,
  selectedRowOf,
  startsAtOrigin,
  trialBoardView,
  trialFrom,
} from "@/entities/game/lib/trial";
import { ShogiBoard } from "@/shared/lib/shogi/board";
import { createKifuView } from "@/entities/game/lib/kifuView";
import { fromIMove, toIMoveMoveFormat } from "@/entities/game/lib/moveConverter";
import { lineUsiMoves } from "@/entities/game/lib/usiMove";
import type {
  BoardLine,
  GamePosition,
  SelectedPosition,
  GameContextState,
  TrialState,
} from "@/entities/game/model/types";
import { buildPlayer, gotoPath } from "@/entities/kifu/lib/buildPlayer";
import { cloneJkf } from "@/entities/kifu/lib/cloneJkf";
import {
  applyKifuHeaderChanges,
  type KifuHeaderChanges,
} from "@/entities/kifu/lib/kifuHeaderFields";
import { cursorFromPlayer, observedPointerOf } from "@/entities/kifu/lib/playerCursor";
import {
  setCommentsByCursorInKifu,
  getCommentsByCursor as getCommentsByCursorFromJkf,
} from "@/entities/kifu/lib/comment";

function errorMessageOf(e: unknown, fallback: string): string {
  return e instanceof Error ? e.message : fallback;
}

type FailedEdit = {
  before: Pick<GameContextState, "jkf" | "cursor" | "branchPlan">;
  restoreCursor: boolean;
};

function withEarlierFailures(
  failed: FailedEdit,
  failedEdits: WeakMap<JKFData, FailedEdit>,
): FailedEdit {
  const earlier = failed.before.jkf && failedEdits.get(failed.before.jkf);
  if (!earlier) return failed;

  return withEarlierFailures(
    { before: earlier.before, restoreCursor: failed.restoreCursor || earlier.restoreCursor },
    failedEdits,
  );
}

/**
 * 盤と棋譜の状態を保持し、{@link useGame}、{@link useLoadedKifuPath}、{@link useGamePosition} に
 * 提供する。プロパティの意味は `GameProviderProps` に記載している。
 */
export function GameProvider({
  children,
  persistence,
  moveGate,
  hideCommentLine,
  onMoveNotAdded,
}: GameProviderProps) {
  const [state, render] = useReducer(gameReducer, initialGameState);

  // 棋譜の書き換えは、保存の完了や棋譜の読み込みの直後に続けて実行する。描画した `state` を基準にすると、
  // 取り消した編集や、前の棋譜を、もう一度盤に戻す。
  const latestStateRef = useRef(initialGameState);
  const dispatch = useCallback((action: GameAction) => {
    latestStateRef.current = gameReducer(latestStateRef.current, action);
    render(action);
  }, []);

  const moveGateRef = useRef(moveGate);
  moveGateRef.current = moveGate;

  const renderedRef = useRef({
    jkf: state.jkf,
    cursor: state.cursor,
    branchPlan: state.branchPlan,
    loadedAbsPath: state.loadedAbsPath,
    persistence,
    trial: state.trial,
    promotionAsk: state.promotionAsk,
    player: null as KifuPlayer | null,
    currentSfen: null as string | null,
  });

  const acceptsMove = useCallback(
    async (move: StandardMoveFormat, player: KifuPlayer): Promise<boolean> => {
      const gate = moveGateRef.current;
      if (gate === undefined) return true;

      const line: BoardLine = {
        kifuPath: latestStateRef.current.loadedAbsPath,
        usiMoves: lineUsiMoves(player),
      };

      const before = latestStateRef.current.jkf;
      const accepted = await gate.accept(move, line);

      return accepted && latestStateRef.current.jkf === before;
    },
    [],
  );

  const persistIfPossible = useCallback(async (jkfToSave: JKFData): AsyncResult<void, string> => {
    const { persistence } = renderedRef.current;
    const { loadedAbsPath } = latestStateRef.current;
    if (!persistence) {
      return Err("保存先が決まっていません");
    }

    if (persistence.absPath !== loadedAbsPath) {
      return Err("保存先が切り替わったため書き込みを中止しました");
    }

    return await persistence.save(jkfToSave);
  }, []);

  const leafTesuu = useMemo(
    () => leafTesuuOfPlan(state.jkf, state.branchPlan),
    [state.jkf, state.branchPlan],
  );

  const cursorView = useMemo(
    () => buildCursorView(state.jkf, state.cursor, leafTesuu),
    [state.jkf, state.cursor, leafTesuu],
  );

  const player = cursorView.player;

  const trialBoard = useMemo(
    () => (state.trial ? trialBoardView(state.trial) : null),
    [state.trial],
  );

  const boardSfen = trialBoard ? trialBoard.currentSfen : (cursorView.currentSfen ?? null);

  const legalMoves = useMemo<LegalMove[]>(() => {
    const sel = state.selectedPosition;
    if (!boardSfen || !sel || state.trial?.rearranging) return [];

    try {
      return sel.type === "square"
        ? legalMovesFrom(boardSfen, { x: sel.x, y: sel.y })
        : legalDropsOf(boardSfen, sel.color, sel.kind);
    } catch {
      return [];
    }
  }, [boardSfen, state.selectedPosition, state.trial?.rearranging]);

  const kifu = useMemo(
    () => (cursorView.jkf ? createKifuView(cursorView.jkf) : null),
    [cursorView.jkf],
  );

  const tesuu = state.cursor?.tesuu ?? 0;
  const view = useMemo<GameView>(() => {
    const { player: _player, jkf: _jkf, ...shown } = cursorView;
    const kifuView: GameView = {
      ...shown,
      kifu,
      legalMoves,
      hasKifu: kifu !== null,
      currentTesuu: tesuu,
      canGoForward: tesuu < shown.totalMoves,
      canGoBackward: tesuu > 0,
      trial: null,
    };
    if (!state.trial || !trialBoard) return kifuView;
    return {
      ...kifuView,
      ...trialBoard,
      canGoForward: state.trial.selected < state.trial.rows.length - 1,
      canGoBackward: state.trial.selected > 0,
      trial: state.trial,
    };
  }, [cursorView, kifu, legalMoves, tesuu, state.trial, trialBoard]);

  renderedRef.current = {
    jkf: state.jkf,
    cursor: state.cursor,
    branchPlan: state.branchPlan,
    loadedAbsPath: state.loadedAbsPath,
    persistence,
    trial: state.trial,
    promotionAsk: state.promotionAsk,
    player,
    currentSfen: view.currentSfen,
  };

  const navigate = useCallback(
    (run: (player: KifuPlayer, branchPlan: BranchPlan) => boolean | void, errorMessage: string) => {
      const { jkf, cursor, branchPlan } = renderedRef.current;
      if (!jkf) return;

      try {
        const player = buildPlayer(jkf, cursor);
        const beforePointer = observedPointerOf(cursor, player);

        const result = run(player, branchPlan);
        if (result === false) return;

        const nextCursor = cursorFromPlayer(player);
        const nextBranchPlan = mergeBranchPlan(nextCursor, branchPlan);

        if (
          nextCursor.tesuuPointer === beforePointer &&
          sameForkPointers(nextBranchPlan, branchPlan)
        ) {
          return;
        }

        dispatch({
          type: "navigated",
          payload: {
            cursor: nextCursor,
            branchPlan: nextBranchPlan,
          },
        });
      } catch (e) {
        console.error(`[game] ${errorMessage}`, e);
      }
    },
    [dispatch],
  );

  const runWrite = useCallback(
    async (
      write: (jkf: JKFData) => AsyncResult<void, string>,
      errorMessage: string,
      blocking: boolean,
    ): AsyncResult<void, string> => {
      const { jkf } = latestStateRef.current;
      if (!jkf) return Ok(undefined);

      try {
        dispatch({ type: "write_started", payload: { blocking } });
        return await write(jkf);
      } catch (e) {
        return Err(errorMessageOf(e, errorMessage));
      } finally {
        dispatch({ type: "write_ended", payload: { blocking } });
      }
    },
    [dispatch],
  );

  const failedEditsRef = useRef(new WeakMap<JKFData, FailedEdit>());
  const savesRef = useRef(new WeakMap<JKFData, AsyncResult<void, string>>());

  const replaceJkf = useCallback(
    async (
      nextJkf: JKFData,
      nextCursor: KifuCursor,
      nextBranchPlan: BranchPlan,
      restoreCursor: boolean,
    ): AsyncResult<void, string> => {
      const before = latestStateRef.current;

      dispatch({
        type: "jkf_replaced",
        payload: {
          jkf: nextJkf,
          cursor: nextCursor,
          branchPlan: nextBranchPlan,
        },
      });

      const saving = persistIfPossible(nextJkf);
      savesRef.current.set(nextJkf, saving);
      const saved = await saving;
      if (!saved.success) {
        const failed = { before, restoreCursor };
        failedEditsRef.current.set(nextJkf, failed);
        const undone = withEarlierFailures(failed, failedEditsRef.current);
        const latest = latestStateRef.current;
        const isSuperseded = latest.jkf !== nextJkf && latest.boardSeq === before.boardSeq;
        dispatch({
          type: "jkf_restored",
          payload: {
            ...undone.before,
            expectedJkf: nextJkf,
            restoreCursor: undone.restoreCursor,
          },
        });
        const laterSave = isSuperseded && latest.jkf ? savesRef.current.get(latest.jkf) : undefined;
        if (laterSave) return await laterSave;
      }
      return saved;
    },
    [dispatch, persistIfPossible],
  );

  const edit = useCallback(
    (
      run: (player: KifuPlayer, nextJkf: JKFData) => boolean | "followed" | void,
      errorMessage: string,
      opt?: { forceCommit?: boolean; background?: boolean },
    ): AsyncResult<void, string> => {
      const { cursor, branchPlan } = latestStateRef.current;
      return runWrite(
        async (jkf) => {
          const nextJkf = cloneJkf(jkf);
          const player = buildPlayer(nextJkf, cursor);
          const beforePointer = observedPointerOf(cursor, player);

          const result = run(player, nextJkf);
          if (result === false) return (await savesRef.current.get(jkf)) ?? Ok(undefined);
          if (result === "followed") {
            const followed = cursorFromPlayer(player);
            const branchPlan = mergeBranchPlan(followed, []);
            dispatch({ type: "navigated", payload: { cursor: followed, branchPlan } });
            return Ok(undefined);
          }

          const nextCursor = cursorFromPlayer(player);
          const moved = nextCursor.tesuuPointer !== beforePointer;
          if (!opt?.forceCommit && !moved) return Ok(undefined);

          const nextBranchPlan = mergeBranchPlan(nextCursor, moved ? [] : branchPlan);
          const saving = replaceJkf(nextJkf, nextCursor, nextBranchPlan, moved);
          savesRef.current.set(nextJkf, saving);
          return await saving;
        },
        errorMessage,
        !opt?.background,
      );
    },
    [runWrite, replaceJkf, dispatch],
  );

  const editBranches = useCallback(
    (
      rewrite: (jkf: JKFData, planned: CursorPath) => BranchEditResult,
      errorMessage: string,
    ): AsyncResult<void, string> => {
      const { cursor, branchPlan } = latestStateRef.current;
      return runWrite(
        async (jkf) => {
          const nextJkf = cloneJkf(jkf);
          const planned = plannedCursorFrom(cursor ?? ROOT_CURSOR, branchPlan);
          const res = rewrite(nextJkf, planned);
          if (!res.changed) return Ok(undefined);

          const next = res.nextCursor ?? planned;
          const nextCursor = cursorFromPlayer(buildPlayer(nextJkf, next));
          const nextBranchPlan = mergeBranchPlan(nextCursor, next.forkPointers);

          return await replaceJkf(nextJkf, nextCursor, nextBranchPlan, true);
        },
        errorMessage,
        true,
      );
    },
    [runWrite, replaceJkf],
  );

  const loadGame = useCallback(
    async (jkf: JKFData, absPath: string): AsyncResult<void, KifuLoadFailure> => {
      try {
        dispatch({ type: "write_started", payload: { blocking: true } });

        const nextJkf = cloneJkf(jkf);

        buildPlayer(nextJkf, ROOT_CURSOR);

        dispatch({
          type: "game_loaded",
          payload: { jkf: nextJkf, absPath, cursor: ROOT_CURSOR },
        });
        return Ok(undefined);
      } catch (e) {
        const cause = e instanceof Error ? e.message : String(e);
        dispatch({ type: "load_failed", payload: { absPath } });
        return Err({ code: "unplayable_initial", absPath, cause });
      } finally {
        dispatch({ type: "write_ended", payload: { blocking: true } });
      }
    },
    [dispatch],
  );

  const showRecordedJkf = useCallback(
    (jkf: JKFData, absPath: string, followTip: boolean) => {
      dispatch({ type: "recorded_jkf_shown", payload: { jkf, absPath, followTip } });
    },
    [dispatch],
  );

  const resetGame = useCallback(() => {
    dispatch({ type: "reset_state" });
  }, [dispatch]);

  const renameLoadedPath = useCallback(
    (absPath: string) => {
      dispatch({ type: "path_renamed", payload: { absPath } });
    },
    [dispatch],
  );

  const selectTrialRowBy = useCallback(
    (next: (trial: TrialState) => number): boolean => {
      const { trial } = renderedRef.current;
      if (!trial) return false;
      const selected = Math.max(0, Math.min(trial.rows.length - 1, next(trial)));
      if (selected !== trial.selected) {
        dispatch({ type: "trial_updated", payload: { trial: { ...trial, selected } } });
      }
      return true;
    },
    [dispatch],
  );

  const selectTrialRow = useCallback(
    (index: number) => {
      selectTrialRowBy(() => index);
    },
    [selectTrialRowBy],
  );

  const enterTrial = useCallback(() => {
    const { trial, currentSfen } = renderedRef.current;
    if (trial || !currentSfen) return;
    dispatch({ type: "trial_updated", payload: { trial: trialFrom(currentSfen) } });
  }, [dispatch]);

  const passTurn = useCallback(() => {
    const { trial } = renderedRef.current;
    if (!trial) return;
    try {
      const next = passTurnFrom(trial);
      if (!next) return;
      dispatch({ type: "trial_updated", payload: { trial: next } });
    } catch (e) {
      console.error("[game] Failed to pass turn", e);
    }
  }, [dispatch]);

  const toggleRearrange = useCallback(() => {
    const { trial } = renderedRef.current;
    if (!trial) return;
    dispatch({
      type: "trial_updated",
      payload: { trial: { ...trial, rearranging: !trial.rearranging } },
    });
  }, [dispatch]);

  const rearrangeTo = useCallback(
    (sfen: string, held: SelectedPosition | null) => {
      const { trial } = renderedRef.current;
      if (!trial?.rearranging) return;
      const next = rearrangedTo(trial, sfen);
      if (next !== trial) dispatch({ type: "trial_updated", payload: { trial: next } });
      dispatch(held ? { type: "set_selection", payload: held } : { type: "clear_selection" });
    },
    [dispatch],
  );

  const exitTrial = useCallback(() => {
    dispatch({ type: "trial_exited" });
  }, [dispatch]);

  const goToIndex = useCallback(
    (index: number) => {
      navigate((player, branchPlan) => {
        gotoPath(player, { tesuu: index, forkPointers: branchPlan });
      }, "Failed to go to index");
    },
    [navigate],
  );

  const nextMove = useCallback(() => {
    if (selectTrialRowBy((trial) => trial.selected + 1)) return;
    navigate((player, branchPlan) => {
      return advanceWithPlan(player, planByTe(branchPlan)).moved;
    }, "Failed to move forward");
  }, [navigate, selectTrialRowBy]);

  const previousMove = useCallback(() => {
    if (selectTrialRowBy((trial) => trial.selected - 1)) return;
    navigate((player) => {
      if (player.tesuu <= 0) return false;
      return player.backward();
    }, "Failed to move backward");
  }, [navigate, selectTrialRowBy]);

  const goToStart = useCallback(() => {
    if (selectTrialRowBy(() => 0)) return;
    navigate((player) => {
      gotoPath(player, ROOT_CURSOR);
    }, "Failed to go to start");
  }, [navigate, selectTrialRowBy]);

  const goToEnd = useCallback(() => {
    if (selectTrialRowBy((trial) => trial.rows.length - 1)) return;
    navigate((player, branchPlan) => {
      const startTesuu = player.tesuu;
      advanceToLeafWithPlan(player, planByTe(branchPlan));
      if (player.tesuu === startTesuu) return false;
    }, "Failed to go to end");
  }, [navigate, selectTrialRowBy]);

  const makeMove = useCallback(
    async (move: StandardMoveFormat): AsyncResult<void, string> => {
      return await edit((player) => {
        const added = applyMoveWithBranch(player, toIMoveMoveFormat(move));
        return added || "followed";
      }, "Failed to make move");
    },
    [edit],
  );

  const swapBranches = useCallback(
    (q: SwapQuery) => {
      const swap = (jkf: JKFData, planned: CursorPath) => swapBranchesInKifu(jkf, q, planned);
      return editBranches(swap, "Failed to swap branches");
    },
    [editBranches],
  );

  const deleteBranch = useCallback(
    (q: DeleteQuery) => {
      const remove = (jkf: JKFData, planned: CursorPath) => deleteBranchInKifu(jkf, q, planned);
      return editBranches(remove, "Failed to delete branch");
    },
    [editBranches],
  );

  const getCommentsByCursor = useCallback(
    (cursor: CursorPath | null) => {
      if (!state.jkf) return [];

      try {
        return getCommentsByCursorFromJkf(state.jkf, cursor);
      } catch {
        return [];
      }
    },
    [state.jkf],
  );

  const isHiddenCommentLine = useCallback(
    (line: string) => hideCommentLine?.(line) ?? false,
    [hideCommentLine],
  );

  const isCurrentBoardSeq = useCallback(
    (boardSeq: number) => latestStateRef.current.boardSeq === boardSeq,
    [],
  );

  const setCommentsByCursor = useCallback(
    (cursor: CursorPath, comments: string[]): AsyncResult<void, string> =>
      edit(
        (_player, nextJkf) => {
          const result = setCommentsByCursorInKifu(nextJkf, cursor, comments);

          if (!result.ok) {
            throw new Error(
              "この手が棋譜の中に見つかりませんでした。棋譜が変わっている可能性があります。コメントを閉じて、もう一度開いてください。",
            );
          }

          return result.changed;
        },
        "Failed to update comments",
        { forceCommit: true, background: true },
      ),
    [edit],
  );

  const rewriteHeader = useCallback(
    (changes: KifuHeaderChanges): AsyncResult<void, string> =>
      edit(
        (_player, nextJkf) => {
          nextJkf.header = applyKifuHeaderChanges(nextJkf, changes);
        },
        "Failed to update header",
        { forceCommit: true },
      ),
    [edit],
  );

  const playIfAccepted = useCallback(
    async (move: StandardMoveFormat, player: KifuPlayer) => {
      if (!(await acceptsMove(move, player))) {
        dispatch({ type: "clear_selection" });
        return;
      }
      const made = await makeMove(move);
      if (made.success) return;
      console.error("[game] 指し手を保存できませんでした", made.error);
      onMoveNotAdded?.(made.error);
    },
    [acceptsMove, makeMove, dispatch, onMoveNotAdded],
  );

  const playOnTrial = useCallback(
    (trial: TrialState, move: StandardMoveFormat) => {
      dispatch({
        type: "trial_updated",
        payload: { trial: pushTrialRow(trial, moveRow(trial, move)) },
      });
    },
    [dispatch],
  );

  const selectSquare = useCallback(
    async (x: number, y: number) => {
      if (!player) return;
      const trial = state.trial;
      if (trial?.rearranging) return;
      const play = async (move: StandardMoveFormat) => {
        if (trial) playOnTrial(trial, move);
        else await playIfAccepted(move, player);
      };

      try {
        const shogi = trial ? ShogiBoard.fromSfen(selectedRowOf(trial).sfen) : player.shogi;
        const piece = shogi.get(x, y);
        const selected = state.selectedPosition;
        const legalMove = view.legalMoves.find((m) => m.to.x === x && m.to.y === y);

        if (selected?.type === "hand") {
          if (legalMove) {
            await play(fromIMove(legalMove, selected.kind, selected.color));
          } else {
            dispatch({ type: "clear_selection" });
          }
          return;
        }

        if (selected?.x === x && selected.y === y) {
          dispatch({ type: "clear_selection" });
          return;
        }

        if (selected && legalMove) {
          const fromPiece = shogi.get(selected.x, selected.y);
          if (!fromPiece) return;
          if (legalMove.promotion === "optional") {
            dispatch({
              type: "promotion_asked",
              payload: fromIMove(legalMove, fromPiece.kind, fromPiece.color),
            });
            return;
          }
          const promote = legalMove.promotion === "forced" ? true : undefined;
          await play(fromIMove(legalMove, fromPiece.kind, fromPiece.color, promote));
          return;
        }

        if (piece?.color === shogi.turn) {
          dispatch({
            type: "set_selection",
            payload: { type: "square", x, y },
          });
        } else {
          dispatch({ type: "clear_selection" });
        }
      } catch (e) {
        console.error("[game] Failed to select square", e);
      }
    },
    [
      player,
      state.trial,
      state.selectedPosition,
      playOnTrial,
      playIfAccepted,
      view.legalMoves,
      dispatch,
    ],
  );

  const answerPromotion = useCallback(
    async (promote: boolean) => {
      const { promotionAsk, trial, player } = renderedRef.current;
      if (!promotionAsk) return;
      dispatch({ type: "promotion_answered" });

      const move: StandardMoveFormat = { ...promotionAsk, promote };
      try {
        if (trial) playOnTrial(trial, move);
        else if (player) await playIfAccepted(move, player);
      } catch (e) {
        console.error("[game] Failed to make move", e);
      }
    },
    [dispatch, playIfAccepted, playOnTrial],
  );

  const selectHand = useCallback(
    (color: Color, kind: Kind) => {
      if (!player || state.trial?.rearranging) return;

      try {
        const sfen = boardSfen ?? player.shogi.toSFENString();
        if (color !== ShogiBoard.fromSfen(sfen).turn) {
          dispatch({ type: "clear_selection" });
          return;
        }

        if (legalDropsOf(sfen, color, kind).length === 0) {
          dispatch({ type: "clear_selection" });
          return;
        }

        dispatch({
          type: "set_selection",
          payload: { type: "hand", color, kind },
        });
      } catch (e) {
        console.error("[game] Failed to select hand", e);
      }
    },
    [player, state.trial?.rearranging, boardSfen, dispatch],
  );

  const clearSelection = useCallback(() => {
    dispatch({ type: "clear_selection" });
  }, [dispatch]);

  const applyCursor = useCallback(
    (cursor: CursorPath) => {
      const { jkf, branchPlan } = renderedRef.current;
      if (!jkf) return;

      try {
        const nextPlayer = buildPlayer(jkf, cursor);
        const nextCursor = cursorFromPlayer(nextPlayer);
        const nextBranchPlan = mergeBranchPlan(nextCursor, branchPlan, cursor.forkPointers);

        dispatch({
          type: "navigated",
          payload: {
            cursor: nextCursor,
            branchPlan: nextBranchPlan,
          },
        });
      } catch (e) {
        console.error("[game] Failed to apply cursor", e);
      }
    },
    [dispatch],
  );

  const contextValue = useMemo<GameContextType>(
    () => ({
      state,
      view,
      loadGame,
      resetGame,
      renameLoadedPath,
      showRecordedJkf,
      goToIndex,
      nextMove,
      previousMove,
      goToStart,
      goToEnd,
      selectSquare,
      answerPromotion,
      selectHand,
      clearSelection,
      swapBranches,
      deleteBranch,
      getCommentsByCursor,
      isHiddenCommentLine,
      isCurrentBoardSeq,
      setCommentsByCursor,
      rewriteHeader,
      applyCursor,
      enterTrial,
      passTurn,
      toggleRearrange,
      rearrangeTo,
      selectTrialRow,
      exitTrial,
    }),
    [
      state,
      view,
      loadGame,
      resetGame,
      renameLoadedPath,
      showRecordedJkf,
      goToIndex,
      nextMove,
      previousMove,
      goToStart,
      goToEnd,
      selectSquare,
      answerPromotion,
      selectHand,
      clearSelection,
      swapBranches,
      deleteBranch,
      getCommentsByCursor,
      isHiddenCommentLine,
      isCurrentBoardSeq,
      setCommentsByCursor,
      rewriteHeader,
      applyCursor,
      enterTrial,
      passTurn,
      toggleRearrange,
      rearrangeTo,
      selectTrialRow,
      exitTrial,
    ],
  );

  const { hasKifu, currentSfen, currentTurn } = view;
  const changedInTrial = view.trial !== null && !startsAtOrigin(view.trial);
  const position = useMemo<GamePosition>(
    () => ({ hasKifu, currentSfen, currentTurn, changedInTrial }),
    [hasKifu, currentSfen, currentTurn, changedInTrial],
  );

  return (
    <GameContext.Provider value={contextValue}>
      <GamePositionContext.Provider value={position}>
        <LoadedKifuPathContext.Provider value={state.loadedAbsPath}>
          {children}
        </LoadedKifuPathContext.Provider>
      </GamePositionContext.Provider>
    </GameContext.Provider>
  );
}
