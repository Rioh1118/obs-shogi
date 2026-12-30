import { oppositeSide, type Side } from "@/entities/game-session";
import type { PlayPhase } from "@/widgets/play-view/lib/playPhase";
import { playerLabel } from "@/widgets/play-view/lib/result";
import {
  RecordElsewhereNote,
  RecordFailureNote,
  RecordPath,
} from "@/widgets/play-view/ui/PlayRecord";
import { RulingFailureNote } from "@/widgets/play-view/ui/PlayProblem";

type Props = { game: Extract<PlayPhase, { kind: "live" }> };

/** 対局中の手番と、相手と、記録先。 */
export function LiveGame({ game }: Props) {
  const labelWithKind = (side: Side) =>
    `${playerLabel(game, side)}（${game.humanSides.includes(side) ? "人" : "エンジン"}）`;

  return (
    <div className="play-view">
      <div className="play-view__headline">
        <h3 className="play-view__heading">
          <span>{game.usiMoves.length}手目</span> {labelWithKind(game.toMove)}の手番です
        </h3>
        {game.awaitingRuling && <span>裁定中</span>}
      </div>
      <p className="play-view__row">
        <span className="play-view__label">相手</span>
        {labelWithKind(oppositeSide(game.toMove))}
      </p>
      <RecordFailureNote />
      <RulingFailureNote reason={game.rulingFailure} />
      <RecordElsewhereNote isOver={false} />
      <RecordPath />
    </div>
  );
}
