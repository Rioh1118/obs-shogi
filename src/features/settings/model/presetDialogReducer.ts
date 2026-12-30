import type { ProbeOutcome } from "@/entities/engine";
import {
  type EnginePreset,
  fitValues,
  type UsiOptionMap,
  withDefinitions,
} from "@/entities/engine-presets";
import type { FitNote } from "@/features/settings/lib/fitNote";
import type { ProbeFailure } from "@/features/settings/lib/probeStatus";

export type PresetDialogState = {
  draft: EnginePreset | null;
  baseline: UsiOptionMap;
  probe: { token: number; enginePath: string } | null;
  probeFailure: ProbeFailure | null;
  fitNote: FitNote | null;
  touched: boolean;
  /** 保存を開始した後に、利用者が値を変更していないこと */
  isSavingAll: boolean;
};

export const initialPresetDialogState: PresetDialogState = {
  draft: null,
  baseline: {},
  probe: null,
  probeFailure: null,
  fitNote: null,
  touched: false,
  isSavingAll: false,
};

export type PresetDialogAction =
  | { type: "opened"; preset: EnginePreset }
  | { type: "replaced"; preset: EnginePreset }
  | { type: "saveStarted" }
  | { type: "saveFailed" }
  | { type: "edited"; update: (cur: EnginePreset) => EnginePreset }
  | { type: "autofilled"; update: (cur: EnginePreset) => EnginePreset }
  | { type: "optionSet"; name: string; value: string | null }
  | { type: "optionsCleared"; names: string[] }
  | { type: "probeStarted"; token: number; enginePath: string }
  | { type: "probeSucceeded"; token: number; outcome: ProbeOutcome; probedAt: string }
  | { type: "probeFailed"; token: number; failure: Omit<ProbeFailure, "enginePath"> }
  | { type: "probeAbandoned" };

function withOption(options: UsiOptionMap, name: string, value: string | null): UsiOptionMap {
  const next = { ...options };
  if (value == null) delete next[name];
  else next[name] = value;
  return next;
}

export function presetDialogReducer(
  state: PresetDialogState,
  action: PresetDialogAction,
): PresetDialogState {
  switch (action.type) {
    case "opened":
      return {
        ...state,
        draft: action.preset,
        baseline: { ...action.preset.options },
        fitNote: null,
        touched: false,
        isSavingAll: false,
      };

    case "replaced":
      return state.touched && !state.isSavingAll
        ? state
        : presetDialogReducer(state, { type: "opened", preset: action.preset });

    case "saveStarted":
      return { ...state, isSavingAll: true };

    case "saveFailed":
      return { ...state, isSavingAll: false };

    case "edited":
    case "autofilled": {
      if (!state.draft) return state;
      const draft = action.update(state.draft);
      if (draft === state.draft) return state;
      if (action.type === "autofilled") return { ...state, draft };
      return { ...state, draft, touched: true, isSavingAll: false };
    }

    case "optionSet":
      if (!state.draft) return state;
      return {
        ...state,
        draft: {
          ...state.draft,
          options: withOption(state.draft.options, action.name, action.value),
        },
        baseline: withOption(state.baseline, action.name, action.value),
        touched: true,
        isSavingAll: false,
      };

    case "optionsCleared": {
      if (!state.draft) return state;
      let options = state.draft.options;
      let baseline = state.baseline;
      for (const name of action.names) {
        options = withOption(options, name, null);
        baseline = withOption(baseline, name, null);
      }
      return {
        ...state,
        draft: { ...state.draft, options },
        baseline,
        fitNote: null,
        touched: true,
        isSavingAll: false,
      };
    }

    case "probeStarted":
      return {
        ...state,
        probe: { token: action.token, enginePath: action.enginePath },
        probeFailure: null,
      };

    case "probeSucceeded": {
      if (state.probe?.token !== action.token) return state;
      const fitted = fitValues(state.baseline, action.outcome.definitions, action.outcome.reserved);
      const note: FitNote = {
        enginePath: action.outcome.enginePath,
        clamped: fitted.clamped,
        dropped: fitted.dropped,
      };
      const cur = state.draft;
      const withDefs = cur ? withDefinitions(cur, action.outcome, action.probedAt) : cur;
      const draft = withDefs && withDefs !== cur ? { ...withDefs, options: fitted.options } : cur;
      return { ...state, draft, probe: null, fitNote: note };
    }

    case "probeFailed":
      if (state.probe?.token !== action.token) return state;
      return {
        ...state,
        probe: null,
        probeFailure: { ...action.failure, enginePath: state.probe.enginePath },
      };

    case "probeAbandoned":
      return { ...state, probe: null };
  }
}
