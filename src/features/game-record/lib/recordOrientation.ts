import type { Side } from "@/entities/game-session";

/**
 * 棋譜を開いた時点の盤の向きを返す。`undefined` は先手を手前にして、`"keep"` は現在の向きを保持する。
 *
 * 記録先の棋譜で、利用者が片方の対局者だけの場合は、利用者を手前にする。それ以外の棋譜は `undefined` を返す。
 */
export function recordStartPov(
  openedPath: string | null,
  recordPath: string | null,
  humanSides: readonly Side[] | null,
): "gote" | "keep" | undefined {
  if (openedPath === null || openedPath !== recordPath || humanSides === null) return undefined;
  if (humanSides.length !== 1) return "keep";
  return humanSides[0] === "white" ? "gote" : undefined;
}
