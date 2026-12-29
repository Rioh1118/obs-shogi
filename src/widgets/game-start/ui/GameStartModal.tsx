import { useURLParams } from "@/shared/lib/router/useURLParams";
import GameStartDialog from "@/widgets/game-start/ui/GameStartDialog";

/** URL の `modal` が `game-start` の間だけ、対局を開始するモーダルを表示する。 */
export default function GameStartModal() {
  const { params } = useURLParams();
  return params.modal === "game-start" && <GameStartDialog />;
}
