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
  chooseAiRoot as chooseAiRootApi,
  chooseRootDir as chooseRootDirApi,
  setRootDir as setRootDirApi,
} from "@/entities/app-config/api/directories";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";
import { createSerialQueue } from "@/shared/lib/serialQueue";

export function AppConfigProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(configReducer, initialState);

  /**
   * `app.json` の書き込みを1本ずつ通す列。順序だけを決める。
   *
   * 並べないと2件目は1件目の保存より前のファイルを読み、`save_config` はファイルごと
   * 置き換えるので1件目の欄が消える。
   *
   * 列に元の設定を持たせない。`chooseRootDir` と `chooseAiRoot` はピッカーを待つので列を通らず、
   * 自分が書いた値を握り続けると、それらが書いた欄を次の書き込みが古い値へ戻す。
   * ワークスペースを選び直した直後にチェックを1つ押すと `root_dir` が消えたパスへ戻る、
   * という形で出る。
   */
  const [enqueue] = useState(createSerialQueue);

  /** 渡した欄だけを差し替えて書く。元の設定は毎回ファイルから読み直す */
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
    // ピッカーを開く前に `loading` を立てない。`loading` は `error` も消すので、
    // 「選ぶのをやめた」だけで直前の失敗の理由が画面から消える。
    // ネイティブのピッカーは自分で画面を止めるので、待たせる表示も要らない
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
        payload: `ワークスペースを開けませんでした。ワークスペースを選択し直してください（${String(err)}）`,
      });
      return null;
    }
  }, []);

  const chooseAiRoot = useCallback(async (opts?: ChooseOpts) => {
    // `chooseRootDir` と同じで、ピッカーを開く前に `loading` を立てない
    try {
      const aiRoot = await chooseAiRootApi(opts);
      if (aiRoot === null) return Ok(null);

      dispatch({ type: "loading" });
      const updated = await loadConfig();
      dispatch({ type: "loaded", payload: updated });
      return Ok(aiRoot);
    } catch (err) {
      // `error` に積まない。積むと `RequireRootDir` が `/` へ飛ばし、呼び出し側が出す失敗ごと消える
      dispatch({ type: "settled" });
      // 理由だけを返す。題と次にすることの文は、失敗を見せる画面が持つ（settings-tabs.md の「失敗」）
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
        // `error` に積まない。積むと `RequireRootDir` が `/` へ飛ばし、呼び出し側が出す失敗ごと消える。
        // 更新が落ちただけで、読めている `config` は生きている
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
          payload: `使うプリセットを保存できませんでした。ワークスペースを選択し直してください（${String(err)}）`,
        });
      }
    },
    [writeFields],
  );

  // 戻り値の型をここに書くのは、`src/__tests__/asyncResultUse.test.ts` が宣言から
  // 名前を拾うため。外すと、この関数を投げっぱなしで呼んだ箇所が機械の目から消える
  const setDisplayConfig = useCallback(
    (patch: DisplayConfigPatch): AsyncResult<void, string> =>
      // `loading` を立てない。タブを押すたびに `isLoading` が上下し、それを見て無効化している
      // 操作（`WorkspaceTab` のボタン、`BootRoute` の分岐）がちらつく
      writeFields(patch).then(
        () => Ok(undefined),
        // `error` に積まない。積むと表示の設定を1つ保存し損ねただけで `RequireRootDir` が unmount する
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
            payload: `設定を読み込めませんでした。ワークスペースを選択し直してください（${String(err)}）`,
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
      chooseAiRoot,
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
      chooseAiRoot,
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
