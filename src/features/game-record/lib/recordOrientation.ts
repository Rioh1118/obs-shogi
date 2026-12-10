import type { Side } from "@/entities/game-session";

/**
 * 記録先の棋譜を盤に開いたときの向き。対局者の片側だけが人で、それが後手なら後手を手前にする。
 * 人対人とエンジン同士は向きを決めない（`docs/spec/features/game-play.md` の「盤の向き」、AC-P21）。
 *
 * - `recordPath`: 書き手が持っている記録先。持っていなければ `null`
 * - `humanSides`: 対局中なら人が指す側。対局中でなければ `null`
 */
export function recordStartPov(
  openedPath: string | null,
  recordPath: string | null,
  humanSides: readonly Side[] | null,
): "gote" | undefined {
  if (openedPath === null || openedPath !== recordPath || humanSides === null) return undefined;
  return humanSides.length === 1 && humanSides[0] === "white" ? "gote" : undefined;
}
