import type { EngineFilesIndex } from "@/shared/api/wire.gen";

type LoadedIndex = { root: string; index: EngineFilesIndex };

/** 失敗した操作。`read` は走査、`select` はフォルダの選択、`create` はフォルダの作成 */
export type ScanFailureKind = "read" | "select" | "create";

export type ScanFailure = { kind: ScanFailureKind; reason: string };

/** エンジンのフォルダの走査の状態。`last` は、最後に成功した走査の結果で、走査に失敗した場合（`read`）は `null` */
export type ScanState =
  | { status: "idle" }
  | { status: "loading"; last: LoadedIndex | null }
  | { status: "ready"; loaded: LoadedIndex }
  | { status: "error"; failure: ScanFailure; last: LoadedIndex | null };

function lastLoaded(scan: ScanState): LoadedIndex | null {
  switch (scan.status) {
    case "ready":
      return scan.loaded;
    case "loading":
    case "error":
      return scan.last;
    case "idle":
      return null;
  }
}

/**
 * `root` の走査の結果を返す。読み込み中の場合と、フォルダの選択または作成に失敗した場合は、同じフォルダの前の結果を返す。
 * 別のフォルダの結果は返さない。
 */
export function indexOfRoot(scan: ScanState, root: string | null): EngineFilesIndex | null {
  const loaded = lastLoaded(scan);
  return loaded?.root === root ? loaded.index : null;
}

/** 最後に成功した走査の結果を保持したまま、読み込み中にする。 */
export function startLoading(scan: ScanState): ScanState {
  return { status: "loading", last: lastLoaded(scan) };
}

/** 最後に成功した走査の結果を保持したまま、失敗にする関数を返す。 */
export function failKeepingIndex(failure: ScanFailure) {
  return (scan: ScanState): ScanState => ({ status: "error", failure, last: lastLoaded(scan) });
}
