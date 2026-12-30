/** 失敗の理由の文を返す。`invoke` は、`Error` ではなく文字列で失敗する。 */
export function causeOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
