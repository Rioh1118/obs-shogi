import type { GameSessionView, Side } from "@/entities/game-session";

/**
 * 投了できる対局者を返す。対局中ではない場合、時計を受信する前、裁定を待っている間、手番の対局者がエンジンの場合は
 * `null` を返す。
 */
export function resignableSide(view: GameSessionView): Side | null {
  if (view.kind !== "live" || view.clocks === null || view.awaitingRuling) return null;
  return view.humanSides.includes(view.toMove) ? view.toMove : null;
}
