import type { GameSessionView, Side } from "@/entities/game-session";

/**
 * 投了できる側。手番の側が人のときだけ（人対人なら手番の側、人対エンジンなら人の手番）。
 * エンジン同士は押せない（AC-P38）。
 *
 * 時計が届くまでの `toMove` は仮の値なので、そのあいだは投了させない（`GameSessionView` の doc）
 */
export function resignableSide(view: GameSessionView): Side | null {
  if (view.kind !== "live" || view.clocks === null || view.awaitingRuling) return null;
  return view.humanSides.includes(view.toMove) ? view.toMove : null;
}
