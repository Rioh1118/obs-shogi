import { sortByRank } from "@/entities/analysis/lib/candidates";
import type { AnalysisAction, AnalysisState } from "@/entities/analysis/model/types";

export const initialState: AnalysisState = {
  isAnalyzing: false,
  analyzedSfen: null,
  analyzedEngineKey: null,
  finished: false,
  stopping: false,
  starting: false,
  candidates: [],
  error: null,
};

export function analysisReducer(state: AnalysisState, action: AnalysisAction): AnalysisState {
  switch (action.type) {
    case "start_analysis":
      return {
        ...state,
        isAnalyzing: true,
        analyzedSfen: action.payload.sfen,
        analyzedEngineKey: action.payload.engineKey,
        finished: false,
        stopping: false,
        starting: false,
        error: null,
      };

    case "hold_intent":
      return {
        ...state,
        isAnalyzing: true,
        analyzedSfen: null,
        analyzedEngineKey: null,
        finished: false,
        error: null,
      };

    case "begin_start":
      return { ...state, starting: true, error: null };

    case "end_start":
      return { ...state, starting: false };

    case "begin_stop":
      return state.isAnalyzing || state.starting ? { ...state, stopping: true } : state;

    case "engine_restored":
      return { ...state, error: null };

    case "stop_analysis":
      return {
        ...state,
        isAnalyzing: false,
        finished: false,
        stopping: false,
      };

    case "finish_analysis":
      if (!state.isAnalyzing) return state;
      return {
        ...state,
        finished: true,
        candidates: sortByRank(action.payload.candidates ?? []),
      };

    case "update_result":
      return { ...state, candidates: sortByRank(action.payload.candidates ?? []) };

    case "set_error":
      return {
        ...state,
        error: action.payload,
        isAnalyzing: false,
        finished: false,
        stopping: false,
      };

    case "clear_results":
      return {
        ...state,
        candidates: [],
        error: null,
      };

    default:
      return state;
  }
}
