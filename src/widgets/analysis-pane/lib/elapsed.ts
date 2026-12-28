/** 経過した秒数を `12s` または `1m 5s` の形式の文字列に変換する。 */
export function formatElapsed(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}
