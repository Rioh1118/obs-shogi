import { useEffect, useRef, useState } from "react";

import { useAppConfig } from "@/entities/app-config";
import { ensureEnginesDir, scanEngineRoot } from "@/entities/engine-files/api/engineFiles";
import {
  failKeepingIndex,
  indexOfRoot,
  startLoading,
  type ScanState,
} from "@/features/settings/lib/engineRootScan";
import { revealFailureNotice } from "@/features/settings/lib/engineFilesNotices";
import { revealInFileManager } from "@/shared/api/shell/revealInFileManager";
import { useNotify } from "@/shared/lib/notification/useNotifications";

/** プリセットのダイアログで、エンジンのフォルダの走査の状態と操作を返す。`index` は、現在のフォルダの結果がない場合に `null` */
export function useEngineFilesIndex() {
  const { config } = useAppConfig();
  const { notify } = useNotify();
  const engineRoot = config?.engine_root ?? null;

  const [scan, setScan] = useState<ScanState>({ status: "idle" });
  const [scanNonce, setScanNonce] = useState(0);

  const currentRootRef = useRef(engineRoot);

  const rescan = () => setScanNonce((n) => n + 1);

  const createEnginesDir = async () => {
    const root = engineRoot;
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
    currentRootRef.current = engineRoot;

    (async () => {
      if (!engineRoot) {
        setScan({ status: "idle" });
        return;
      }

      setScan(startLoading);
      try {
        const index = await scanEngineRoot(engineRoot);
        if (cancelled) return;
        setScan({ status: "ready", loaded: { root: engineRoot, index } });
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
  }, [engineRoot, scanNonce]);

  return {
    hasRoot: Boolean(engineRoot),
    index: indexOfRoot(scan, engineRoot),
    scan,
    rescan,
    createEnginesDir,
    openEnginesDir,
  };
}

export type EngineFilesIndexState = ReturnType<typeof useEngineFilesIndex>;
