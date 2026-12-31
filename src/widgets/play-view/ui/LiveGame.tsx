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
  const moveCount = `${game.usiMoves.length}手目`;
  const longestHeadline = (side: Side) => `${moveCount}　${labelWithKind(side)}の手番です　裁定中`;

  return (
    <div className="play-view">
      <div
        className="play-view__turn"
        data-black={longestHeadline("black")}
        data-white={longestHeadline("white")}
      >
        <div>
          <h3 className="play-view__heading">
            <span>{moveCount}</span> {labelWithKind(game.toMove)}の手番です
          </h3>
          {game.awaitingRuling && <span className="play-view__ruling">裁定中</span>}
        </div>
      </div>
      <p className="play-view__row">
        <span className="play-view__label">相手</span>
        <span
          className="play-view__opponent"
          data-black={labelWithKind("black")}
          data-white={labelWithKind("white")}
        >
          <span>{labelWithKind(oppositeSide(game.toMove))}</span>
        </span>
      </p>
      <RecordFailureNote />
      <RulingFailureNote reason={game.rulingFailure} />
      <RecordElsewhereNote isOver={false} />
      <RecordPath />
    </div>
  );
}
