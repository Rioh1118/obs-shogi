import type { Color, Kind } from "@/shared/lib/shogi/values";
import { useCallback, useMemo, useReducer, useRef } from "react";
import { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";

import { gameReducer } from "@/entities/game/model/reducer";
import {
  initialGameState,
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
  asBranchPlan,
  mergeBranchPlan,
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

export function GameProvider({
  children,
  persistence,
  moveGate,
  hideCommentLine,
}: GameProviderProps) {
  const [state, dispatch] = useReducer(gameReducer, initialGameState);

  /**
   * 盤の着手を通す判定。
   *
   * `ref` に映すのは、`selectSquare` の依存に入れると対局の手番や時計が動くたびに
   * 着手の関数が作り直され、盤の全体が描き直されるため。
   */
  const moveGateRef = useRef(moveGate);
  moveGateRef.current = moveGate;

  /** `moveGate` へ渡すためだけに、`state.loadedAbsPath` を映す */
  const loadedPathRef = useRef(state.loadedAbsPath);
  loadedPathRef.current = state.loadedAbsPath;

  /**
   * いま盤に載っている棋譜そのもの。積む相手が入れ替わったかを同一性で決める。
   * パスで見分けると、同じファイルを開き直したときに素通りする。
   */
  const loadedJkfRef = useRef(state.jkf);
  loadedJkfRef.current = state.jkf;

  /**
   * 局面を動かす関数と棋譜を書き換える関数が読む、最後の描画の値。
   *
   * `ref` に映すのは、依存に入れると1手ごとにそれらの関数が作り直され、それを受け取る
   * 棋譜の一覧の全行が描き直されるため。書き込み先（`persistence` と `loadedAbsPath`）も
   * ここから読む。書く棋譜だけを新しい描画から取ると、前の描画の宛先の検査を通って
   * 次の棋譜の中身が前の棋譜のファイルへ入る。
   */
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

  /**
   * 盤で決まった手を積んでよいかを返す。`moveGate` が無ければ常に積める。
   *
   * 対局の記録先の棋譜では積まない。積むのは記録の書き手で、盤が積むと Rust の写しと
   * 食い違った指し手列で裁定を返すことになり、断られたまま対局が終わる。
   */
  const acceptsMove = useCallback(
    async (move: StandardMoveFormat, player: KifuPlayer): Promise<boolean> => {
      const gate = moveGateRef.current;
      if (gate === undefined) return true;

      const line: BoardLine = {
        kifuPath: loadedPathRef.current,
        usiMoves: lineUsiMoves(player),
      };

      // 待つ前に、積む相手を写しておく。`moveGate` は対局中 `submit_game_move` の往復を待つので、
      // その間に別の棋譜が載りうる。気づかずに進むと、`selectSquare` が握っている
      // 1つ前の棋譜の中身を、新しく載った棋譜の宛先へ保存する
      const before = loadedJkfRef.current;
      const accepted = await gate.accept(move, line);

      return accepted && loadedJkfRef.current === before;
    },
    [],
  );

  // 失敗を `state.error` へ積み、呼び出し元にも返す。
  //
  // `state.error` を描く部品はまだ無い。「保存済み」と出す側が成否を
  // 見られないと、書けなかった本文が画面から消えて、利用者だけが保存されたと信じる。
  const persistIfPossible = useCallback(async (jkfToSave: JKFData): AsyncResult<void, string> => {
    const { persistence, loadedAbsPath } = renderedRef.current;
    if (!persistence) {
      const msg = "保存先が決まっていません";
      dispatch({ type: "set_error", payload: msg });
      return Err(msg);
    }

    // 書き込み先が読み込んでいる棋譜と同じときだけ書く（`GamePersistence` の `absPath`）。
    // 棋譜の保存は全部 `replaceJkf` からここを通るので、検査はここ1つで足りる。
    //
    // 盤に載せられなかったとき（`game.md` の E16）は `loadedAbsPath` が据え置かれ、
    // 次の棋譜が載るまで書き込みはここで止まる。指した手は一瞬出てから戻る。
    // 理由は `GameFileTreeBridge` が断りとして出す。
    //
    // `renameLoadedPath` はこの据え置きを崩さない。橋は載せられたときだけ `jkfData` を
    // `loadedJkfDataRef` へ写すので、載せられなかった棋譜の改名では撃たれない。
    if (persistence.absPath !== loadedAbsPath) {
      const msg = "保存先が切り替わったため書き込みを中止しました";
      dispatch({ type: "set_error", payload: msg });
      return Err(msg);
    }

    const res = await persistence.save(jkfToSave);
    if (!res.success) {
      // 待っている間に棋譜が別物になっていたら積まない（`write_failed`）。
      // 積むと、別のファイルの失敗が新しく開いたファイルの上に出る。
      dispatch({ type: "write_failed", payload: { error: res.error, expectedJkf: jkfToSave } });
      return Err(res.error);
    }
    return Ok(undefined);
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

  // 検討盤の間は、盤の局面の欄をこちらから出す（`GameView` の doc）
  const trialBoard = useMemo(
    () => (state.trial ? trialBoardView(state.trial) : null),
    [state.trial],
  );

  /** 盤に出ている局面。駒を掴む・指す判定はこれを読む */
  const boardSfen = trialBoard ? trialBoard.currentSfen : (cursorView.currentSfen ?? null);

  const legalMoves = useMemo<LegalMove[]>(() => {
    const sel = state.selectedPosition;
    // 置き直しで掴んでいる駒は、どこへでも置ける。合法手の升に色を付けると、置ける升が限られて見える
    if (!boardSfen || !sel || state.trial?.rearranging) return [];

    try {
      return sel.type === "square"
        ? legalMovesFrom(boardSfen, { x: sel.x, y: sel.y })
        : legalDropsOf(boardSfen, sel.color, sel.kind);
    } catch {
      return [];
    }
  }, [boardSfen, state.selectedPosition, state.trial?.rearranging]);

  // 棋譜が替わったときだけ作り直す。カーソルで作り直すと、棋譜の全体を読む画面が1手ごとに組み直す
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
        dispatch({ type: "clear_error" });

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
        const msg = errorMessageOf(e, errorMessage);
        dispatch({ type: "set_error", payload: msg });
      }
    },
    [],
  );

  /**
   * 棋譜を書き換える処理を、書き込み中の数え上げと失敗の受け取りで包む。
   * 棋譜が無ければ何もせず `Ok` を返す。
   *
   * 利用者が起動していない書き込みでは `blocking` を立てない（`isLoading` の doc）。
   */
  const runWrite = useCallback(
    async (
      write: (jkf: JKFData) => AsyncResult<void, string>,
      errorMessage: string,
      blocking: boolean,
    ): AsyncResult<void, string> => {
      const { jkf } = renderedRef.current;
      if (!jkf) return Ok(undefined);

      try {
        dispatch({ type: "write_started", payload: { blocking } });
        dispatch({ type: "clear_error" });
        return await write(jkf);
      } catch (e) {
        const msg = errorMessageOf(e, errorMessage);
        dispatch({ type: "set_error", payload: msg });
        return Err(msg);
      } finally {
        dispatch({ type: "write_ended", payload: { blocking } });
      }
    },
    [],
  );

  /** 棋譜を先に置き換えてから保存し、書けなければ置き換える前へ戻す。 */
  const replaceJkf = useCallback(
    async (
      nextJkf: JKFData,
      nextCursor: KifuCursor,
      restoreCursor: boolean,
    ): AsyncResult<void, string> => {
      const before = renderedRef.current;

      dispatch({
        type: "jkf_replaced",
        payload: {
          jkf: nextJkf,
          cursor: nextCursor,
          branchPlan: asBranchPlan([...nextCursor.forkPointers]),
        },
      });

      const saved = await persistIfPossible(nextJkf);
      if (!saved.success) {
        dispatch({
          type: "jkf_restored",
          payload: { ...before, expectedJkf: nextJkf, restoreCursor },
        });
      }
      return saved;
    },
    [persistIfPossible],
  );

  // `Ok` は「棋譜が意図どおりになり、書けた」。書き込みが失敗したら `Err` を返す。
  // 何も変えなかった場合（棋譜が無い / `run` が `false` を返した / 局面が動かなかった）も
  // `Ok` にする。呼び出し側にとって「変える必要が無かった」は失敗ではない。
  const edit = useCallback(
    (
      run: (player: KifuPlayer, nextJkf: JKFData) => boolean | void,
      errorMessage: string,
      opt?: { forceCommit?: boolean; background?: boolean },
    ): AsyncResult<void, string> => {
      const { cursor } = renderedRef.current;
      return runWrite(
        async (jkf) => {
          const nextJkf = cloneJkf(jkf);
          const player = buildPlayer(nextJkf, cursor);
          const beforePointer = observedPointerOf(cursor, player);

          const result = run(player, nextJkf);
          if (result === false) return Ok(undefined);

          const nextCursor = cursorFromPlayer(player);
          const moved = nextCursor.tesuuPointer !== beforePointer;
          if (!opt?.forceCommit && !moved) return Ok(undefined);

          return await replaceJkf(nextJkf, nextCursor, moved);
        },
        errorMessage,
        !opt?.background,
      );
    },
    [runWrite, replaceJkf],
  );

  const editBranches = useCallback(
    (
      rewrite: (jkf: JKFData, cursor: KifuCursor | null) => BranchEditResult,
      errorMessage: string,
    ): AsyncResult<void, string> => {
      const { cursor } = renderedRef.current;
      return runWrite(
        async (jkf) => {
          const nextJkf = cloneJkf(jkf);
          const res = rewrite(nextJkf, cursor);
          if (!res.changed) return Ok(undefined);

          const baseCursor = res.nextCursor ?? cursor ?? ROOT_CURSOR;
          const rebuilt = buildPlayer(nextJkf, baseCursor);

          // 分岐の入れ替え・削除は自分でカーソルを動かすので、戻すときも一緒に戻す
          return await replaceJkf(nextJkf, cursorFromPlayer(rebuilt), true);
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
        dispatch({ type: "clear_error" });
        dispatch({ type: "write_started", payload: { blocking: true } });

        const nextJkf = cloneJkf(jkf);

        // 盤に載せられることを検査する。`new KifuPlayer` は `ShogiBoard.fromInitial(kifu.initial)` を
        // 通るので、`preset: "OTHER"` で `initial.data.board` が壊れていれば投げる。
        // **`game.md` の E16 はこの1行だけが根拠。** 返り値を使わないが、消すと壊れた棋譜が
        // `state.jkf` に入り、`buildCursorView` の catch で盤が黙って空になる。
        buildPlayer(nextJkf, ROOT_CURSOR);

        dispatch({
          type: "game_loaded",
          payload: { jkf: nextJkf, absPath, cursor: ROOT_CURSOR },
        });
        return Ok(undefined);
      } catch (e) {
        const cause = e instanceof Error ? e.message : String(e);
        dispatch({ type: "set_error", payload: cause });
        // 宛先も残す。`error` は文字列なのでどのファイルの失敗か分からず、
        // その棋譜が載るのを待っている側（`usePositionHitNavigation`）が
        // 要求を捨てられない
        dispatch({ type: "load_failed", payload: { absPath } });
        // 例外の文は開発者向けで利用者に出せないので、`code` を返す
        return Err({ code: "unplayable_initial", absPath, cause });
      } finally {
        dispatch({ type: "write_ended", payload: { blocking: true } });
      }
    },
    [],
  );

  const showRecordedJkf = useCallback((jkf: JKFData, absPath: string, followTip: boolean) => {
    dispatch({ type: "recorded_jkf_shown", payload: { jkf, absPath, followTip } });
  }, []);

  const resetGame = useCallback(() => {
    dispatch({ type: "reset_state" });
  }, []);

  const renameLoadedPath = useCallback((absPath: string) => {
    dispatch({ type: "path_renamed", payload: { absPath } });
  }, []);

  /**
   * 検討盤の間、手の移動は検討盤の一覧の中を動く。検討盤にいれば `true`（行が変わらなくても）。
   * 一覧の端より先へは動かない
   */
  const selectTrialRowBy = useCallback((next: (trial: TrialState) => number): boolean => {
    const { trial } = renderedRef.current;
    if (!trial) return false;
    const selected = Math.max(0, Math.min(trial.rows.length - 1, next(trial)));
    if (selected !== trial.selected) {
      dispatch({ type: "trial_updated", payload: { trial: { ...trial, selected } } });
    }
    return true;
  }, []);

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
  }, []);

  const passTurn = useCallback(() => {
    const { trial } = renderedRef.current;
    if (!trial) return;
    try {
      const next = passTurnFrom(trial);
      if (!next) return;
      dispatch({ type: "trial_updated", payload: { trial: next } });
    } catch (e) {
      dispatch({ type: "set_error", payload: errorMessageOf(e, "Failed to pass turn") });
    }
  }, []);

  const toggleRearrange = useCallback(() => {
    const { trial } = renderedRef.current;
    if (!trial) return;
    dispatch({
      type: "trial_updated",
      payload: { trial: { ...trial, rearranging: !trial.rearranging } },
    });
  }, []);

  const rearrangeTo = useCallback((sfen: string, held: SelectedPosition | null) => {
    const { trial } = renderedRef.current;
    if (!trial?.rearranging) return;
    const next = rearrangedTo(trial, sfen);
    if (next !== trial) dispatch({ type: "trial_updated", payload: { trial: next } });
    dispatch(held ? { type: "set_selection", payload: held } : { type: "clear_selection" });
  }, []);

  const exitTrial = useCallback(() => {
    dispatch({ type: "trial_exited" });
  }, []);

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
        applyMoveWithBranch(player, toIMoveMoveFormat(move));
      }, "Failed to make move");
    },
    [edit],
  );

  const swapBranches = useCallback(
    (q: SwapQuery) => {
      const swap = (jkf: JKFData, cursor: KifuCursor | null) => swapBranchesInKifu(jkf, q, cursor);
      return editBranches(swap, "Failed to swap branches");
    },
    [editBranches],
  );

  const deleteBranch = useCallback(
    (q: DeleteQuery) => {
      const remove = (jkf: JKFData, cursor: KifuCursor | null) =>
        deleteBranchInKifu(jkf, q, cursor);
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

  const setCommentsByCursor = useCallback(
    (cursor: CursorPath, comments: string[]): AsyncResult<void, string> =>
      edit(
        (_player, nextJkf) => {
          const result = setCommentsByCursorInKifu(nextJkf, cursor, comments);

          if (!result.ok) {
            // この文字列はノートの赤い箱にそのまま出る。同じ場所を指し続ける間は書き直しても
            // 直らないので、何をすれば直るかを書く。
            throw new Error(
              "この手が棋譜の中に見つかりませんでした。棋譜が変わっている可能性があります。ノートを閉じて開き直してください",
            );
          }

          return result.changed;
        },
        "Failed to update comments",
        // 自動保存は利用者が起動しない。棋譜一覧の行を止めない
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
      // 採られなければ選択だけ解く
      if (!(await acceptsMove(move, player))) {
        dispatch({ type: "clear_selection" });
        return;
      }
      await makeMove(move); // async-result-ignored: 盤には出す場所が無い → #277
    },
    [makeMove, acceptsMove],
  );

  /**
   * 検討盤で決まった手を、棋譜に積まずに検討盤の行にする。`moveGate` は通さない
   * （対局を始めている間と対局中は検討盤に入れない）
   */
  const playOnTrial = useCallback((trial: TrialState, move: StandardMoveFormat) => {
    dispatch({
      type: "trial_updated",
      payload: { trial: pushTrialRow(trial, moveRow(trial, move)) },
    });
  }, []);

  const selectSquare = useCallback(
    async (x: number, y: number) => {
      if (!player) return;
      const trial = state.trial;
      // 置き直している間の押下は `rearrangeTo` へ行く。ここへ来ても指さない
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
        const msg = errorMessageOf(e, "Failed to select square");
        dispatch({ type: "set_error", payload: msg });
      }
    },
    [player, state.trial, view.legalMoves, state.selectedPosition, playIfAccepted, playOnTrial],
  );

  // 聞いてから盤が替わった待ちは `gameReducer` が捨てているので、ここで局面を見直さない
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
        const msg = errorMessageOf(e, "Failed to make move");
        dispatch({ type: "set_error", payload: msg });
      }
    },
    [playIfAccepted, playOnTrial],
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
        const msg = errorMessageOf(e, "Failed to select hand");
        dispatch({ type: "set_error", payload: msg });
      }
    },
    [player, boardSfen, state.trial?.rearranging],
  );

  const clearSelection = useCallback(() => {
    dispatch({ type: "clear_selection" });
  }, []);

  const clearError = useCallback(() => {
    dispatch({ type: "clear_error" });
  }, []);

  const applyCursor = useCallback((cursor: CursorPath) => {
    const { jkf, branchPlan } = renderedRef.current;
    if (!jkf) return;

    try {
      dispatch({ type: "clear_error" });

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
      const msg = errorMessageOf(e, "Failed to apply cursor");
      dispatch({ type: "set_error", payload: msg });
    }
  }, []);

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
      setCommentsByCursor,
      rewriteHeader,
      clearError,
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
      setCommentsByCursor,
      rewriteHeader,
      clearError,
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
