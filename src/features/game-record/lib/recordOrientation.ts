import type { Side } from "@/entities/game-session";

/**
 * 記録先の棋譜を盤に開いたときの向き（`docs/spec/features/game-play.md` の「盤の向き」、AC-P21）。
 *
 * - 対局者の片側だけが人なら、人が手前: 後手なら `"gote"`、先手なら `undefined`（既定の向き）
 * - 人対人とエンジン同士は、始める前の向きのまま: `"keep"`
 * - 記録先でない棋譜か、書き手が記録先を持っていない: `undefined`（棋譜が入れ替わったら既定へ戻す、普段の決まり）
 *
 * `recordPath` は書き手が持っている記録先（持っていなければ `null`）、
 * `humanSides` は書き手が持つ、人が指す側（記録先を持っていなければ `null`）。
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
