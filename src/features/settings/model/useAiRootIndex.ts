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

/** プリセット編集の候補を読む。開いている間に AI ルートが変わったら読み直す。 */
export function useAiRootIndex() {
  const { config } = useAppConfig();
  const { notify } = useNotify();
  const aiRoot = config?.ai_root ?? null;

  const [scan, setScan] = useState<ScanState>({ status: "idle" });
  const [scanNonce, setScanNonce] = useState(0);

  /**
   * いま指しているルート。`await` の後に読み、結果を書いてよいかを判定する。
   * `aiRoot` は設定からしか変わらないので、下の effect で書く。
   */
  const currentRootRef = useRef(aiRoot);

  const rescan = () => setScanNonce((n) => n + 1);

  const createEnginesDir = async () => {
    const root = aiRoot;
    if (!root) return;
    try {
      setScan(startLoading);
      await ensureEnginesDir(root);

      // 切り替え後の走査は effect が走らせている。`rescan` を重ねると同じルートをもう一度読む
      if (root !== currentRootRef.current) return;
      rescan();
    } catch (e) {
      // 前のルートの失敗を新しいルートの画面へ書かない。書くと候補が塞がる
      if (root !== currentRootRef.current) return;
      setScan(failKeepingIndex({ kind: "create", reason: String(e) }));
    }
  };

  /**
   * `engines` の場所をファイル管理ソフトで開く。開けなければエンジン管理タブの「開く」と同じ通知を出し、
   * 読み直す（消えていれば、帯が「フォルダを作成」に変わる）
   */
  const openEnginesDir = async (path: string) => {
    const revealed = await revealInFileManager(path);
    if (revealed.success) return;
    // TODO(#448): webview の console は配布ビルドに残らず、届くのは開発中だけ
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
