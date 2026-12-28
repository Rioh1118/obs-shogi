import { useEffect, useRef, useState } from "react";

import { useAppConfig } from "@/entities/app-config";
import { ensureEnginesDir, scanAiRoot } from "@/entities/ai-library/api/aiLibrary";
import {
  failKeepingIndex,
  indexOfRoot,
  startLoading,
  type ScanState,
} from "@/features/settings/lib/aiRootScan";
import { revealFailureNotice } from "@/features/settings/lib/aiLibraryNotices";
import { revealInFileManager } from "@/shared/api/shell/revealInFileManager";
import { useNotify } from "@/shared/lib/notification/useNotifications";

/** プリセットのダイアログで、エンジンのフォルダの走査の状態と操作を返す。`index` は、現在のフォルダの結果がない場合に `null` */
export function useAiRootIndex() {
  const { config } = useAppConfig();
  const { notify } = useNotify();
  const aiRoot = config?.ai_root ?? null;

  const [scan, setScan] = useState<ScanState>({ status: "idle" });
  const [scanNonce, setScanNonce] = useState(0);

  const currentRootRef = useRef(aiRoot);

  const rescan = () => setScanNonce((n) => n + 1);

  const createEnginesDir = async () => {
    const root = aiRoot;
    if (!root) return;
    try {
      setScan(startLoading);
      await ensureEnginesDir(root);

      if (root !== currentRootRef.current) return;
      rescan();
    } catch (e) {
      if (root !== currentRootRef.current) return;
      setScan(failKeepingIndex({ kind: "create", reason: String(e) }));
    }
  };

  const openEnginesDir = async (path: string) => {
    const revealed = await revealInFileManager(path);
    if (revealed.success) return;
    // TODO(#448): WebView のコンソールの出力は、配布するビルドでは記録されない
    console.error("[EnginesDirBand] フォルダを開けなかった", path, revealed.error);
    rescan();
    notify(revealFailureNotice("engines/", path));
  };

  useEffect(() => {
    let cancelled = false;
    currentRootRef.current = aiRoot;

    (async () => {
      if (!aiRoot) {
        setScan({ status: "idle" });
        return;
      }

      setScan(startLoading);
      try {
        const index = await scanAiRoot(aiRoot);
        if (cancelled) return;
        setScan({ status: "ready", loaded: { root: aiRoot, index } });
      } catch (e) {
        if (cancelled) return;
        setScan({
          status: "error",
          failure: { kind: "read", reason: String(e) },
          last: null,
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [aiRoot, scanNonce]);

  return {
    hasRoot: Boolean(aiRoot),
    index: indexOfRoot(scan, aiRoot),
    scan,
    rescan,
    createEnginesDir,
    openEnginesDir,
  };
}

export type AiRootIndexState = ReturnType<typeof useAiRootIndex>;
