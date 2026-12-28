import { asBranchPlan, mergeBranchPlan, sameForkPointers } from "@/entities/kifu/model/cursor";
import { cursorOnReplacedKifu } from "@/entities/kifu/lib/cursorOnReplacedKifu";
import type { GameAction, GameContextState } from "@/entities/game/model/types";
import { initialGameState } from "@/entities/game/model/types";

function withBlockingWrites(
  blockingWrites: number,
): Pick<GameContextState, "blockingWrites" | "isLoading"> {
  return { blockingWrites, isLoading: blockingWrites > 0 };
}

export function gameReducer(state: GameContextState, action: GameAction): GameContextState {
  const next = step(state, action);
  return next.promotionAsk !== null && boardChanged(state, next)
    ? { ...next, promotionAsk: null }
    : next;
}

function boardChanged(prev: GameContextState, next: GameContextState): boolean {
  return prev.cursor?.tesuuPointer !== next.cursor?.tesuuPointer || prev.trial !== next.trial;
}

function step(state: GameContextState, action: GameAction): GameContextState {
  switch (action.type) {
    case "game_loaded":
      return {
        jkf: action.payload.jkf,
        cursor: action.payload.cursor,
        branchPlan: asBranchPlan([...action.payload.cursor.forkPointers]),
        selectedPosition: null,
        loadedAbsPath: action.payload.absPath,
        boardSeq: state.boardSeq + 1,
        loadFailedAbsPath: null,
        loadFailedSeq: state.loadFailedSeq,
        ...withBlockingWrites(state.blockingWrites),
        error: null,
        trial: null,
        promotionAsk: null,
      };

    case "navigated":
      return {
        ...state,
        cursor: action.payload.cursor,
        branchPlan: sameForkPointers(action.payload.branchPlan, state.branchPlan)
          ? state.branchPlan
          : action.payload.branchPlan,
        selectedPosition: null,
        error: null,
        trial: null,
      };

    case "jkf_replaced":
      return {
        ...state,
        jkf: action.payload.jkf,
        cursor: action.payload.cursor,
        branchPlan: action.payload.branchPlan,
        selectedPosition: null,
        error: null,
      };

    case "jkf_restored":
      if (state.jkf !== action.payload.expectedJkf) return state;

      return action.payload.restoreCursor
        ? {
            ...state,
            jkf: action.payload.jkf,
            cursor: action.payload.cursor,
            branchPlan: action.payload.branchPlan,
            selectedPosition: null,
            trial: null,
          }
        : { ...state, jkf: action.payload.jkf };

    case "recorded_jkf_shown": {
      if (state.jkf === null || state.loadedAbsPath !== action.payload.absPath) return state;
      const cursor = cursorOnReplacedKifu(
        { jkf: state.jkf, cursor: state.cursor },
        action.payload.jkf,
        action.payload.followTip,
      );
      if (cursor === null) return state;

      const moved = cursor.tesuuPointer !== state.cursor?.tesuuPointer;
      return {
        ...state,
        jkf: action.payload.jkf,
        cursor,
        branchPlan: mergeBranchPlan(cursor, state.branchPlan),
        selectedPosition: moved ? null : state.selectedPosition,
      };
    }

    case "path_renamed":
      if (state.jkf === null) return state;
      if (state.loadedAbsPath === action.payload.absPath) return state;
      return { ...state, loadedAbsPath: action.payload.absPath };

    case "set_selection":
      return {
        ...state,
        selectedPosition: action.payload,
      };

    case "clear_selection":
      return state.selectedPosition === null ? state : { ...state, selectedPosition: null };

    case "write_started": {
      if (!action.payload.blocking) return state;
      return { ...state, ...withBlockingWrites(state.blockingWrites + 1) };
    }

    case "write_ended": {
      if (!action.payload.blocking) return state;
      return { ...state, ...withBlockingWrites(Math.max(0, state.blockingWrites - 1)) };
    }

    case "set_error":
      return {
        ...state,
        error: action.payload,
      };

    case "write_failed":
      if (state.jkf !== action.payload.expectedJkf) return state;
      return { ...state, error: action.payload.error };

    case "clear_error":
      return state.error === null ? state : { ...state, error: null };

    case "trial_updated":
      return { ...state, trial: action.payload.trial, selectedPosition: null };

    case "trial_exited":
      return state.trial === null ? state : { ...state, trial: null, selectedPosition: null };

    case "promotion_asked":
      return { ...state, promotionAsk: action.payload };

    case "promotion_answered":
      return state.promotionAsk === null ? state : { ...state, promotionAsk: null };

    case "load_failed":
      return {
        ...state,
        loadFailedAbsPath: action.payload.absPath,
        loadFailedSeq: state.loadFailedSeq + 1,
      };

    case "reset_state":
      return {
        ...initialGameState,
        ...withBlockingWrites(state.blockingWrites),
        boardSeq: state.boardSeq + 1,
        loadFailedSeq: state.loadFailedSeq,
      };

    default:
      return state;
  }
}
