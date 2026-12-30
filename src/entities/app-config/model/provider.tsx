import { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import type { ReactNode } from "react";
import type {
  AppConfig,
  AppConfigContextType,
  ChooseOpts,
  DisplayConfigPatch,
  GameStartConfigPatch,
  SaveDirConfigPatch,
  MateSearchConfigPatch,
} from "@/entities/app-config/model/types";

import { AppConfigContext } from "@/entities/app-config/model/context";
import { configReducer, initialState } from "@/entities/app-config/model/reducer";
import { loadConfig, saveConfig } from "@/entities/app-config/api/config";
import {
  chooseEngineRoot as chooseEngineRootApi,
  chooseRootDir as chooseRootDirApi,
  setRootDir as setRootDirApi,
} from "@/entities/app-config/api/directories";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";
import { createSerialQueue } from "@/shared/lib/serialQueue";

/**
 * マウントされた時点で `app.json` を読み込んで、設定と、設定を変更する関数を `useAppConfig` に
 * 提供する
 */
export function AppConfigProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(configReducer, initialState);

  const [enqueue] = useState(createSerialQueue);

  const writeFields = useCallback(
    (patch: Partial<AppConfig>): Promise<void> =>
      enqueue(async () => {
        const base = await loadConfig();
        const next: AppConfig = { ...base, ...patch };

        await saveConfig(next);
        dispatch({ type: "loaded", payload: next });
      }),
    [enqueue],
  );

  const chooseRootDir = useCallback(async (opts?: ChooseOpts) => {
    try {
      const rootDir = await chooseRootDirApi(opts);

      if (rootDir === null) return null;

      dispatch({ type: "loading" });
      const updated = await loadConfig();
      dispatch({ type: "loaded", payload: updated });
      return rootDir;
    } catch (err) {
      dispatch({
        type: "error",
        payload: {
          title: "ワークスペースを開けませんでした",
          hint: "別のフォルダを選択するか、フォルダの権限を確認してください。",
          detail: String(err),
        },
      });
      return null;
    }
  }, []);

  const chooseEngineRoot = useCallback(async (opts?: ChooseOpts) => {
    try {
      const engineRoot = await chooseEngineRootApi(opts);
      if (engineRoot === null) return Ok(null);

      dispatch({ type: "loading" });
      const updated = await loadConfig();
      dispatch({ type: "loaded", payload: updated });
      return Ok(engineRoot);
    } catch (err) {
      dispatch({ type: "settled" });
      return Err(String(err));
    }
  }, []);

  const setRootDir = useCallback(
    async (rootDir: string) => {
      dispatch({ type: "loading" });
      try {
        await enqueue(() => setRootDirApi(rootDir));
        const updated = await loadConfig();
        dispatch({ type: "loaded", payload: updated });
        return Ok(undefined);
      } catch (err) {
        dispatch({ type: "settled" });
        return Err(`ワークスペースを更新できませんでした（${String(err)}）`);
      }
    },
    [enqueue],
  );

  const setLastPresetId = useCallback(
    async (presetId: string | null) => {
      dispatch({ type: "loading" });
      try {
        await writeFields({ last_preset_id: presetId });
      } catch (err) {
        dispatch({
          type: "error",
          payload: {
            title: "使うプリセットを保存できませんでした",
            hint: "棋譜のファイルは変わっていません。フォルダをもう一度選択すると、続けられます。",
            detail: String(err),
          },
        });
      }
    },
    [writeFields],
  );

  const setDisplayConfig = useCallback(
    (patch: DisplayConfigPatch): AsyncResult<void, string> =>
      writeFields(patch).then(
        () => Ok(undefined),
        (err: unknown) => Err(`表示の設定を保存できませんでした: ${String(err)}`),
      ),
    [writeFields],
  );

  const setMateSearchConfig = useCallback(
    (patch: MateSearchConfigPatch): AsyncResult<void, string> =>
      writeFields(patch).then(
        () => Ok(undefined),
        (err: unknown) => Err(String(err)),
      ),
    [writeFields],
  );

  const setGameStartConfig = useCallback(
    (patch: GameStartConfigPatch): AsyncResult<void, string> =>
      writeFields(patch).then(
        () => Ok(undefined),
        (err: unknown) => Err(String(err)),
      ),
    [writeFields],
  );

  const setSaveDirConfig = useCallback(
    (patch: SaveDirConfigPatch): AsyncResult<void, string> =>
      writeFields(patch).then(
        () => Ok(undefined),
        (err: unknown) => Err(String(err)),
      ),
    [writeFields],
  );

  useEffect(() => {
    let cancelled = false;

    (async () => {
      dispatch({ type: "loading" });
      try {
        const config = await loadConfig();
        if (!cancelled) dispatch({ type: "loaded", payload: config });
      } catch (err) {
        if (!cancelled) {
          dispatch({
            type: "error",
            payload: {
              title: "設定を読み込めませんでした",
              hint: "棋譜のファイルは変わっていません。フォルダをもう一度選択すると、続けられます。",
              detail: String(err),
            },
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const value = useMemo<AppConfigContextType>(
    () => ({
      ...state,
      chooseRootDir,
      chooseEngineRoot,
      setRootDir,
      setLastPresetId,
      setDisplayConfig,
      setMateSearchConfig,
      setGameStartConfig,
      setSaveDirConfig,
    }),
    [
      state,
      chooseRootDir,
      chooseEngineRoot,
      setRootDir,
      setLastPresetId,
      setDisplayConfig,
      setMateSearchConfig,
      setGameStartConfig,
      setSaveDirConfig,
    ],
  );

  return <AppConfigContext.Provider value={value}>{children}</AppConfigContext.Provider>;
}
