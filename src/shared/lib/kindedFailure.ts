/**
 * `invoke` が reject した値から、Rust のエラーの種類とメッセージを取得する。
 *
 * `kinds` にない種類と、`kind` がない値（IPC の失敗など）では、`kind` を `unknown` にする。
 */
export function readKindedFailure<K extends string>(
  error: unknown,
  kinds: Record<K, true>,
): { kind: K | "unknown"; message: string } {
  if (typeof error === "object" && error !== null && "kind" in error) {
    const { kind, message } = error as { kind: unknown; message?: unknown };
    const text = typeof message === "string" ? message : String(error);
    const known = typeof kind === "string" && Object.prototype.hasOwnProperty.call(kinds, kind);
    return { kind: known ? (kind as K) : "unknown", message: text };
  }
  return { kind: "unknown", message: error instanceof Error ? error.message : String(error) };
}
