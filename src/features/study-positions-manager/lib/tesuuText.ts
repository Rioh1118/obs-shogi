import { buildPreviewDataFromSfen } from "@/entities/position/lib/buildPreviewDataFromSfen";

/** SFEN の手数の文を返す。局面として読み取れない SFEN の場合は `null` を返す。 */
export function tesuuTextOf(sfen: string): string | null {
  if (!buildPreviewDataFromSfen(sfen)) return null;
  const tesuu = parseInt(sfen.trim().split(/\s+/)[3] ?? "", 10) || 0;
  return `${tesuu}手目`;
}
