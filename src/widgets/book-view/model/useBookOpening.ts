import { useCallback } from "react";
import { rememberBook, useBook } from "@/entities/book";
import { useAppConfig } from "@/entities/app-config";
import { pickBookFile } from "@/shared/api/picker/pickBookFile";

/**
 * 定跡を開く操作を返す。
 *
 * `open` は、開けた場合だけ最近開いた定跡の一覧に追加する。`browse` はファイルを選択するダイアログを開いて、
 * 選択を取り消した場合は何も実行しない。ダイアログを開けない場合は、定跡の失敗として表示する。
 */
export function useBookOpening() {
  const { openBook, reportError } = useBook();
  const { config, setDisplayConfig } = useAppConfig();
  const recents = config?.book_recent_paths;

  const open = useCallback(
    async (path: string): Promise<void> => {
      const opened = await openBook(path);
      if (!opened.success || opened.data === null) return;

      void setDisplayConfig({ book_recent_paths: rememberBook(recents, path) }); // async-result-ignored: 失敗しても、開いた定跡は使用できる
    },
    [openBook, setDisplayConfig, recents],
  );

  const browse = useCallback(async (): Promise<void> => {
    let picked: string | null;
    try {
      picked = await pickBookFile();
    } catch (e) {
      reportError({
        code: "unknown",
        message: `定跡を選択する画面を開けませんでした（${String(e)}）。最近開いた定跡の一覧から選択してください。`,
        path: null,
      });
      return;
    }

    if (picked) await open(picked);
  }, [open, reportError]);

  return { open, browse };
}
