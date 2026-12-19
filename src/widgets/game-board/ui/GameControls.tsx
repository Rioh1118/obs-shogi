import { ChevronFirst, ChevronLeft, ChevronRight, ChevronLast } from "lucide-react";
import ControlButton from "@/shared/ui/ControlButton";
import "@/widgets/game-board/ui/GameControls.scss";
import { useGame } from "@/entities/game";
import { useCommandKey, withKey } from "@/entities/keybinding";
import { TrialToggleButton } from "@/features/trial-board";

const ICON_SIZE = 20;

/**
 * 棋譜の中の移動。最初、前の手、次の手、最後。キーでも同じことをする（`useKifuNavigationKeys`）。
 * 検討盤の間は検討盤の一覧の中を動く。右端の「検討盤」で検討盤に出入りする
 */
function GameControls() {
  const { view, goToStart, previousMove, nextMove, goToEnd } = useGame();

  const canGoBack = view.canGoBackward;
  const canGoNext = view.canGoForward;
  const startKey = useCommandKey("kifu.start");
  const previousKey = useCommandKey("kifu.previous");
  const nextKey = useCommandKey("kifu.next");
  const endKey = useCommandKey("kifu.end");

  return (
    <div className="game-controls">
      <ControlButton
        onClick={goToStart}
        disabled={!canGoBack}
        title={withKey("最初に戻る", startKey)}
      >
        <ChevronFirst size={ICON_SIZE} aria-hidden="true" />
      </ControlButton>

      <ControlButton
        onClick={previousMove}
        disabled={!canGoBack}
        title={withKey("前の手", previousKey)}
      >
        <ChevronLeft size={ICON_SIZE} aria-hidden="true" />
      </ControlButton>

      <ControlButton onClick={nextMove} disabled={!canGoNext} title={withKey("次の手", nextKey)}>
        <ChevronRight size={ICON_SIZE} aria-hidden="true" />
      </ControlButton>

      <ControlButton onClick={goToEnd} disabled={!canGoNext} title={withKey("最後に進む", endKey)}>
        <ChevronLast size={ICON_SIZE} aria-hidden="true" />
      </ControlButton>

      <TrialToggleButton />
    </div>
  );
}
export default GameControls;
