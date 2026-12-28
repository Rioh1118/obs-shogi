/** ISO 8601 の日時を、OS のタイムゾーンの `2025-03-21` の形式で返す。解釈できない文字列では、空文字列を返す。 */
export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** ISO 8601 の日時を、OS のタイムゾーンの `3/21` の形式で返す。解釈できない文字列では、空文字列を返す。 */
export function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getMonth() + 1}/${d.getDate()}`;
}
