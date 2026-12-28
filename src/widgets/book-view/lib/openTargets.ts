import { bookFileName, bookParentPath, readRecentBooks } from "@/entities/book";

/** 定跡を開く一覧の1件。`note` は、同じ名前のファイルを区別するための説明である。 */
export type BookOpenTarget = {
  path: string;
  name: string;
  note: string;
};

type Sources = {
  presetBookPath: string | null;
  presetName: string | null;
  recents: readonly string[] | null | undefined;
};

/** プリセットの定跡と、最近開いた定跡の一覧を返す。両方にあるパスは `fromPreset` だけに含める。 */
export function bookOpenTargets(sources: Sources): {
  fromPreset: BookOpenTarget[];
  recent: BookOpenTarget[];
} {
  const { presetBookPath, presetName, recents } = sources;

  const fromPreset = presetBookPath
    ? [
        {
          path: presetBookPath,
          name: bookFileName(presetBookPath),
          note: presetName ? `${presetName} の定跡` : "選んでいるプリセットの定跡",
        },
      ]
    : [];

  const recent = readRecentBooks(recents)
    .filter((path) => path !== presetBookPath)
    .map((path) => ({
      path,
      name: bookFileName(path),
      note: bookParentPath(path),
    }));

  return { fromPreset, recent };
}
