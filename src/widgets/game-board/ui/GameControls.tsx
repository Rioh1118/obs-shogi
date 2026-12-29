import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight } from "lucide-react";
import { useGame } from "@/entities/game";
import { useCommandKey, withKey } from "@/entities/keybinding";
import { TrialToggleButton } from "@/features/trial-board";
import ControlButton from "@/shared/ui/ControlButton";
import "@/widgets/game-board/ui/GameControls.scss";

const MOVES = [
  { command: "kifu.start", label: "最初に戻る", Icon: ChevronFirst, back: true },
  { command: "kifu.previous", label: "前の手", Icon: ChevronLeft, back: true },
  { command: "kifu.next", label: "次の手", Icon: ChevronRight, back: false },
  { command: "kifu.end", label: "最後に進む", Icon: ChevronLast, back: false },
] as const;

function MoveButton({ command, label, Icon, back }: (typeof MOVES)[number]) {
  const { view, goToStart, previousMove, nextMove, goToEnd } = useGame();
  const key = useCommandKey(command);
  const run = {
    "kifu.start": goToStart,
    "kifu.previous": previousMove,
    "kifu.next": nextMove,
    "kifu.end": goToEnd,
  }[command];

  return (
    <ControlButton
      onClick={run}
      disabled={back ? !view.canGoBackward : !view.canGoForward}
      title={withKey(label, key)}
    >
      <Icon size={20} aria-hidden="true" />
    </ControlButton>
  );
}

function GameControls() {
  return (
    <div className="game-controls">
      {MOVES.map((move) => (
        <MoveButton key={move.command} {...move} />
      ))}
      <TrialToggleButton />
    </div>
  );
}

export default GameControls;
