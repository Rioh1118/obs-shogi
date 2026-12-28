import { useCallback, useEffect, useRef, useState } from "react";

import { useAppConfig } from "@/entities/app-config";
import {
  createAiProfileDirs,
  ensureEnginesDir,
  scanAiRoot,
} from "@/entities/ai-library/api/aiLibrary";
import { describeFsError, isNameInputError, type FsError } from "@/entities/file-tree";
import { revealInFileManager } from "@/shared/api/shell/revealInFileManager";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import { readContents, type AiLibraryContents } from "@/features/settings/lib/aiLibraryContents";
import { revealFailureNotice, staleCreateNotice } from "@/features/settings/lib/aiLibraryNotices";
import {
  failKeepingIndex,
  indexOfRoot,
  startLoading,
  type ScanState,
} from "@/features/settings/lib/aiRootScan";

/**
 * 評価関数と定跡のフォルダの作成の結果。
 *
 * - `FsError`: 名前を変更すると成功する失敗。入力欄に表示する
 * - `diagnosed`: その他の失敗。`scan` に設定したので、呼び出し側は表示しない
 * - `stale`: 作成している間に、エンジンのフォルダが変更された。結果は通知した
 */
export type CreateAiFolderResult = "created" | FsError | "diagnosed" | "stale";

type AiLibraryActions = {
  selectRoot: () => Promise<void>;
  rescan: () => void;
  createEnginesDir: () => Promise<void>;
  openAiRoot: () => void;
  openEnginesDir: () => void;
  createAiFolder: (name: string) => Promise<CreateAiFolderResult>;
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 設定の画面で、エンジンのフォルダの走査の状態と、フォルダに対する操作を返す。フォルダが変わると、走査し直す。 */
export function useAiLibrary() {
  const { config, chooseAiRoot } = useAppConfig();
  const { notify } = useNotify();

  const savedRoot = config?.ai_root ?? "";
  const [aiRootPath, setAiRootPath] = useState(savedRoot);

  const [scan, setScan] = useState<ScanState>({ status: "idle" });

  const scanSeqRef = useRef(0);

  const currentRootRef = useRef(aiRootPath.trim());

  const scanRoot = useCallback(async (root: string) => {
    const trimmed = root.trim();
    if (!trimmed) return;
    const seq = ++scanSeqRef.current;
    setScan(startLoading);
    try {
      const index = await scanAiRoot(trimmed);
      if (seq !== scanSeqRef.current) return;
      setScan({ status: "ready", loaded: { root: trimmed, index } });
    } catch (e) {
      if (seq !== scanSeqRef.current) return;

      setScan({ status: "error", failure: { kind: "read", reason: messageOf(e) }, last: null });
    }
  }, []);

  useEffect(() => {
    currentRootRef.current = savedRoot.trim();
    setAiRootPath(savedRoot);
    void scanRoot(savedRoot);
  }, [savedRoot, scanRoot]);

  const selectRoot = async () => {
    const before = currentRootRef.current;

    const picked = await chooseAiRoot({ force: true });
    if (!picked.success) {
      setScan(failKeepingIndex({ kind: "select", reason: picked.error }));
      return;
    }
    if (picked.data === null) return;

    const sameRoot = picked.data.trim() === before;
    currentRootRef.current = picked.data.trim();
    setAiRootPath(picked.data);

    if (sameRoot) await scanRoot(picked.data);
  };

  const createEnginesDir = async () => {
    const root = aiRootPath.trim();
    setScan(startLoading);
    try {
      await ensureEnginesDir(root);
      if (root !== currentRootRef.current) return;
      await scanRoot(root);
    } catch (e) {
      if (root !== currentRootRef.current) return;
      setScan(failKeepingIndex({ kind: "create", reason: messageOf(e) }));
    }
  };

  const revealOrNotify = async (label: string, path: string) => {
    const revealed = await revealInFileManager(path);
    if (revealed.success) return;

    // TODO(#448): WebView のコンソールの出力は、配布するビルドでは記録されない
    console.error("[EngineFolderSections] フォルダを開けなかった", path, revealed.error);

    void scanRoot(currentRootRef.current);

    notify(revealFailureNotice(label, path));
  };

  const createAiFolder = async (name: string): Promise<CreateAiFolderResult> => {
    const root = aiRootPath.trim();
    const created = await createAiProfileDirs(root, name);

    if (root !== currentRootRef.current) {
      const outcome = created.success
        ? "created"
        : isNameInputError(created.error.code)
          ? "name-error"
          : "failed";
      notify(staleCreateNotice(root, name, outcome));
      return "stale";
    }
    if (!created.success) {
      if (isNameInputError(created.error.code)) return created.error;

      setScan(failKeepingIndex({ kind: "create", reason: describeFsError(created.error.code) }));
      return "diagnosed";
    }

    await scanRoot(root);
    return "created";
  };

  const index = indexOfRoot(scan, aiRootPath.trim());

  const contents: AiLibraryContents = readContents(index);

  const actions: AiLibraryActions = {
    selectRoot,
    rescan: () => void scanRoot(aiRootPath),
    createEnginesDir,
    openAiRoot: () => void revealOrNotify("エンジンのフォルダ", aiRootPath),
    openEnginesDir: () => void revealOrNotify("engines/", contents.enginesDirPath),
    createAiFolder,
  };

  return { configLoaded: config !== null, aiRootPath, scan, contents, actions };
}
