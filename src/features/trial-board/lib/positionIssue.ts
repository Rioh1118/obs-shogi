import { inspectPosition } from "@/entities/position/lib/inspectPosition";
import { stateFromSfen } from "@/entities/position/lib/positionDraft";

/**
 * 局面が将棋の規則に反していれば、断りの1行目（局面を組むタブと同じ文言）。反していなければ `null`。
 *
 * 検討盤では反則の局面を盤に置けるが、エンジンには送らない（`docs/spec/features/trial-board.md` の
 * 「失敗の見せ方」）。どれを反則とするかは `inspectPosition` が決める。
 */
export function positionIssueOf(sfen: string): string | null {
  const state = stateFromSfen(sfen);
  if (!state) return null;
  return inspectPosition(state).issues[0]?.message ?? null;
}
