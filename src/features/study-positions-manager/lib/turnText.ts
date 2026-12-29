import { buildPreviewDataFromSfen } from "@/entities/position/lib/buildPreviewDataFromSfen";

function tesuuOf(sfen: string): number {
  const tokens = sfen.trim().split(/\s+/);
  return tokens.length >= 4 ? parseInt(tokens[3], 10) || 0 : 0;
}

/** 手番と手数の文を返す。局面として読み取れない SFEN の場合は `null` を返す。 */
export function turnTextOf(sfen: string): string | null {
  const preview = buildPreviewDataFromSfen(sfen);
  if (!preview) return null;
  return `${preview.turn === 0 ? "先手" : "後手"} ${tesuuOf(sfen)}手目`;
}
