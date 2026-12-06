import type { AiRootIndex } from "@/entities/ai-library/api/aiLibrary";

/**
 * 読めた索引と、読んだルート
 *
 * ルートを持たせないと、別のルートを選んだ直後に前の索引が残り、「engines/ を開く」が前のフォルダを開く。
 */
type LoadedIndex = { root: string; index: AiRootIndex };

/**
 * 失敗を受けた操作。画面は題をこれで分ける
 *
 * - `read`: フォルダを読めなかった
 * - `select`: 選ぶダイアログが失敗した
 * - `create`: `engines/` か、名前のせいでない評価関数と定跡のフォルダの作成が失敗した
 *
 * 1つの題にまとめると、作成の失敗に「読み込めませんでした」と事実と違う題が付く。
 */
export type ScanFailureKind = "read" | "select" | "create";

/** 失敗の種類と、利用者に添える理由。理由は文にせず、画面の側で文に入れる */
export type ScanFailure = { kind: ScanFailureKind; reason: string };

/**
 * AI ルートの読み取りの状態
 *
 * `loading` と `error` も最後に読めた索引を持つ。捨てると `classifyEnginesDir` が `unknown` を返し、
 * 帯や「開く」が消えて、作成済みのフォルダに何もできなくなる。ルートを読めなかったときだけ捨てる。
 */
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

/** `root` の索引。別のルートの索引は返さない。切り替えた直後はまだ何も読めていない */
export function indexOfRoot(scan: ScanState, root: string | null): AiRootIndex | null {
  const loaded = lastLoaded(scan);
  return loaded?.root === root ? loaded.index : null;
}

/** 読めた索引を残して読み取りを始める */
export function startLoading(scan: ScanState): ScanState {
  return { status: "loading", last: lastLoaded(scan) };
}

/** 失敗を積む更新。読めていた索引は残す */
export function failKeepingIndex(failure: ScanFailure) {
  return (scan: ScanState): ScanState => ({ status: "error", failure, last: lastLoaded(scan) });
}
