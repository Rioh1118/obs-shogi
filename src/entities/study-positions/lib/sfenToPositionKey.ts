/**
 * SFEN から、同じ局面であるかの比較に使用するキーを作成する。キーは手数を含まない。SFEN の項目が
 * 4つより少ない場合は、空の文字列を返す。
 */
export function sfenToPositionKey(sfen: string): string {
  const tokens = sfen.trim().split(/\s+/);
  if (tokens.length < 4) return "";
  return `${tokens[0]} ${tokens[1]} ${tokens[2]}`;
}
