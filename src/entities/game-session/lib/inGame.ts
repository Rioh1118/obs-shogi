import type { GameSessionView } from "@/entities/game-session/model/types";

/** 対局の開始を待っている間と、対局中に真を返す */
export function isInGame(
  view: GameSessionView,
): view is Extract<GameSessionView, { kind: "starting" | "live" }> {
  return view.kind === "starting" || view.kind === "live";
}
