import type { PlayPhase } from "@/widgets/play-view/lib/playPhase";
import { GameInfo } from "@/widgets/play-view/ui/GameInfo";
import { RecordElsewhereNote, RecordFailureNote } from "@/widgets/play-view/ui/PlayRecord";
import { RulingFailureNote } from "@/widgets/play-view/ui/PlayProblem";

type Props = { game: Extract<PlayPhase, { kind: "live" }> };

/** 対局中の、対局の情報と、失敗の案内。 */
export function LiveGame({ game }: Props) {
  return (
    <div className="play-view">
      <RecordFailureNote />
      <RulingFailureNote reason={game.rulingFailure} />
      <RecordElsewhereNote isOver={false} />
      <GameInfo players={game} />
    </div>
  );
}
