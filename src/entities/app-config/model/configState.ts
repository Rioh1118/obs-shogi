import type { AppConfig, AppConfigFailure } from "@/entities/app-config/model/types";

export type ConfigState = {
  config: AppConfig | null;
  isLoading: boolean;
  /** 起動した時点で `app.json` を読み込めなかった失敗。ある間は、作業画面を表示できない */
  error: AppConfigFailure | null;
};

export type ConfigAction =
  | { type: "loading" }
  | { type: "loaded"; payload: AppConfig }
  /** 失敗を呼び出し側に返して、`error` を設定しない場合に使用する */
  | { type: "settled" }
  | { type: "error"; payload: AppConfigFailure };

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
  }
}
