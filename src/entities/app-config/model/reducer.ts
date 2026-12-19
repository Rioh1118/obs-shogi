import type { ConfigAction, ConfigState } from "@/entities/app-config/model/types";

export const initialState: ConfigState = {
  config: null,
  isLoading: true,
  error: null,
};

export function configReducer(state: ConfigState, action: ConfigAction): ConfigState {
  switch (action.type) {
    case "loading":
      return { ...state, isLoading: true, error: null };
    case "loaded":
      return { config: action.payload, isLoading: false, error: null };
    case "settled":
      return { ...state, isLoading: false };
    case "error":
      return { ...state, isLoading: false, error: action.payload };
    default:
      throw new Error("Unknown action type");
  }
}
