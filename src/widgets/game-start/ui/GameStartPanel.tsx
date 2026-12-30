import { useURLParams } from "@/shared/lib/router/useURLParams";
import OpenedGameStart from "@/widgets/game-start/ui/OpenedGameStart";

/** URL の `modal` が `game-start` の間だけ、対局を開始するパネルを表示する。 */
export default function GameStartPanel() {
  const { params } = useURLParams();
  return params.modal === "game-start" && <OpenedGameStart />;
}
