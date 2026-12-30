import { loadConfig, saveConfig } from "@/entities/app-config/api/config";
import { chooseEngineRoot, chooseRootDir, setRootDir } from "@/entities/app-config/api/directories";
import type { ConfigAction } from "@/entities/app-config/model/configState";
import type { AppConfig, AppConfigFailure, ConfigActions } from "@/entities/app-config/model/types";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";
import { createSerialQueue } from "@/shared/lib/serialQueue";

type Failure = Omit<AppConfigFailure, "detail">;

const SELECT_AGAIN =
  "棋譜のファイルは変わっていません。フォルダをもう一度選択すると、続けられます。";

const FAILURES = {
  load: { title: "設定を読み込めませんでした", hint: SELECT_AGAIN },
  chooseRoot: {
    title: "ワークスペースを開けませんでした",
    hint: "別のフォルダを選択するか、フォルダの権限を確認してください。",
  },
  savePreset: { title: "使うプリセットを保存できませんでした", hint: SELECT_AGAIN },
} as const satisfies Record<string, Failure>;

/**
 * 設定を読み込む関数と、変更する関数を作成する。設定の状態の変化を `dispatch` に渡す。
 *
 * 変更は1件ずつ、前の保存が完了した後に `app.json` を読み込み直して保存する。連続した変更が、
 * 前の変更を上書きしないためである。フォルダを選択する関数は、ダイアログを閉じるまで完了しないので、
 * この順番に含めない。
 */
export function createConfigActions(dispatch: (action: ConfigAction) => void): {
  actions: ConfigActions;
  /** 起動した時点の設定を読み込む。返した関数を呼び出した後は、結果を `dispatch` に渡さない */
  loadAtStartup: () => () => void;
} {
  const enqueue = createSerialQueue();

  const reload = async () => {
    dispatch({ type: "loaded", payload: await loadConfig() });
  };

  const fail = (failure: Failure, reason: unknown) => {
    dispatch({ type: "error", payload: { ...failure, detail: String(reason) } });
  };

  const savePatch = (patch: Partial<AppConfig>) =>
    enqueue(async () => {
      const config: AppConfig = { ...(await loadConfig()), ...patch };
      await saveConfig(config);
      dispatch({ type: "loaded", payload: config });
    });

  const trySavePatch = async (patch: Partial<AppConfig>): AsyncResult<void, string> => {
    try {
      await savePatch(patch);
      return Ok(undefined);
    } catch (reason) {
      return Err(String(reason));
    }
  };

  const loadAtStartup = () => {
    let isCancelled = false;
    dispatch({ type: "loading" });
    loadConfig().then(
      (config) => {
        if (!isCancelled) dispatch({ type: "loaded", payload: config });
      },
      (reason: unknown) => {
        if (isCancelled) return;
        fail(FAILURES.load, reason);
      },
    );
    return () => {
      isCancelled = true;
    };
  };

  const actions: ConfigActions = {
    chooseRootDir: async (opts) => {
      try {
        const rootDir = await chooseRootDir(opts);
        if (rootDir === null) return null;
        dispatch({ type: "loading" });
        await reload();
        return rootDir;
      } catch (reason) {
        fail(FAILURES.chooseRoot, reason);
        return null;
      }
    },

    chooseEngineRoot: async (opts) => {
      try {
        const engineRoot = await chooseEngineRoot(opts);
        if (engineRoot === null) return Ok(null);
        dispatch({ type: "loading" });
        await reload();
        return Ok(engineRoot);
      } catch (reason) {
        dispatch({ type: "settled" });
        return Err(String(reason));
      }
    },

    setRootDir: async (rootDir) => {
      dispatch({ type: "loading" });
      try {
        await enqueue(() => setRootDir(rootDir));
        await reload();
        return Ok(undefined);
      } catch (reason) {
        dispatch({ type: "settled" });
        return Err(`ワークスペースを更新できませんでした（${String(reason)}）`);
      }
    },

    setLastPresetId: async (presetId) => {
      dispatch({ type: "loading" });
      try {
        await savePatch({ last_preset_id: presetId });
      } catch (reason) {
        fail(FAILURES.savePreset, reason);
      }
    },

    setDisplayConfig: async (patch) => {
      const saved = await trySavePatch(patch);
      return saved.success ? saved : Err(`表示の設定を保存できませんでした: ${saved.error}`);
    },
    setMateSearchConfig: trySavePatch,
    setGameStartConfig: trySavePatch,
    setSaveDirConfig: trySavePatch,
  };

  return { actions, loadAtStartup };
}
