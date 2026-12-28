import { inspectPosition } from "@/entities/position/lib/inspectPosition";
import { stateFromSfen } from "@/entities/position/lib/positionDraft";

/** エンジンに送れない局面の、最初の理由を返す。問題がない場合と、SFEN を読み取れない場合は `null` を返す。 */
export function positionIssueOf(sfen: string): string | null {
  const state = stateFromSfen(sfen);
  if (!state) return null;
  return inspectPosition(state).issues[0]?.message ?? null;
}
