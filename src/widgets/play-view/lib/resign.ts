import type { GameSessionView, Side } from "@/entities/game-session";

/**
 * 投了できる対局者を返す。対局中ではない場合、時計を受信する前、裁定を待っている間、手番の対局者がエンジンの場合は
 * `null` を返す。
 */
export function resignableSide(view: GameSessionView): Side | null {
  if (view.kind !== "live" || view.clocks === null || view.awaitingRuling) return null;
  return view.humanSides.includes(view.toMove) ? view.toMove : null;
}

/** 「投了する」のボタンの `title` を返す。投了できない場合は、理由を返す。 */
export function resignTitle(view: GameSessionView): string {
  if (resignableSide(view) !== null) return "投了する";
  if (view.kind !== "live") return "始まりきってから投了できます";
  if (view.humanSides.length === 0) return "エンジン同士の対局では投了できません";
  return "人の手番で投了できます";
}
