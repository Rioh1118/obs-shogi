import type {
  EnginePreset,
  EnginePresetsState,
  PresetId,
  PresetsLoadNotice,
  SaveFailure,
} from "@/entities/engine-presets/model/types";

type EnginePresetsAction =
  | { type: "loading" }
  | {
      type: "loaded";
      payload: {
        presets: EnginePreset[];
        selectedPresetId: PresetId | null;
        writable: boolean;
        unreadableCount: number;
        loadNotice: PresetsLoadNotice | null;
        saveFailure: SaveFailure | null;
      };
    }
  | { type: "error"; payload: string }
  | { type: "set_presets"; payload: EnginePreset[] }
  | { type: "save_failed"; payload: SaveFailure }
  | { type: "set_selected"; payload: PresetId | null }
  | { type: "selection_saved" }
  | { type: "selection_save_failed"; payload: { reason: string } };

export const initialState: EnginePresetsState = {
  status: "idle",
  error: null,
  presets: [],
  selectedPresetId: null,
  writable: false,
  unreadableCount: 0,
  loadNotice: null,
  loadSeq: 0,
  saveFailure: null,
  selectionSaveFailure: null,
};

export function reducer(
  state: EnginePresetsState,
  action: EnginePresetsAction,
): EnginePresetsState {
  switch (action.type) {
    case "loading":
      return { ...state, status: "loading", error: null };
    case "loaded":
      return {
        status: "ok",
        error: null,
        presets: action.payload.presets,
        selectedPresetId: action.payload.selectedPresetId,
        writable: action.payload.writable,
        unreadableCount: action.payload.unreadableCount,
        loadNotice: action.payload.loadNotice,
        loadSeq: state.loadSeq + 1,
        saveFailure: action.payload.saveFailure,
        selectionSaveFailure: state.selectionSaveFailure,
      };
    case "error":
      return { ...state, status: "error", error: action.payload };
    case "set_presets":
      return { ...state, presets: action.payload, saveFailure: null };
    case "save_failed":
      return { ...state, saveFailure: action.payload };
    case "set_selected":
      return { ...state, selectedPresetId: action.payload };
    case "selection_saved":
      return state.selectionSaveFailure ? { ...state, selectionSaveFailure: null } : state;
    case "selection_save_failed":
      return { ...state, selectionSaveFailure: action.payload };
    default:
      return state;
  }
}
