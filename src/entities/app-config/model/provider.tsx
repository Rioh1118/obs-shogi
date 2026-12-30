import { useEffect, useMemo, useReducer, useState, type ReactNode } from "react";

import { createConfigActions } from "@/entities/app-config/model/configActions";
import { configReducer, initialState } from "@/entities/app-config/model/configState";
import { AppConfigContext } from "@/entities/app-config/model/context";
import type { AppConfigContextType } from "@/entities/app-config/model/types";

/**
 * マウントされた時点で `app.json` を読み込んで、設定と、設定を変更する関数を `useAppConfig` に
 * 提供する
 */
export function AppConfigProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(configReducer, initialState);
  const [{ actions, loadAtStartup }] = useState(() => createConfigActions(dispatch));

  useEffect(() => loadAtStartup(), [loadAtStartup]);

  const value = useMemo<AppConfigContextType>(() => ({ ...state, ...actions }), [state, actions]);

  return <AppConfigContext.Provider value={value}>{children}</AppConfigContext.Provider>;
}
