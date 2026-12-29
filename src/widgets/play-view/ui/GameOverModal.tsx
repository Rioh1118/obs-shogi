import { useState } from "react";
import { useGameSession, type GameId } from "@/entities/game-session";
import GameOverDialog from "@/widgets/play-view/ui/GameOverDialog";

/** 対局が終局した時点で、結果を表示する。閉じた後は、同じ対局の結果をもう一度表示しない。 */
export default function GameOverModal() {
  const { view } = useGameSession();
  const [dismissed, setDismissed] = useState<GameId | null>(null);
  if (view.kind !== "over" || view.gameId === dismissed) return null;

  return <GameOverDialog over={view} onClose={() => setDismissed(view.gameId)} />;
}
