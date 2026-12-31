import Button from "@/shared/ui/Button/Button";
import type { PlayPhase } from "@/widgets/play-view/lib/playPhase";
import { gameResultLabel, gameResultSummary } from "@/widgets/play-view/lib/result";
import { closeResult } from "@/widgets/play-view/model/closedResult";
import { GameInfo } from "@/widgets/play-view/ui/GameInfo";
import { RecordElsewhereNote, UnrecordedMovesNote } from "@/widgets/play-view/ui/PlayRecord";
import { PlayProblem, RulingFailureNote } from "@/widgets/play-view/ui/PlayProblem";

type Props = { over: Extract<PlayPhase, { kind: "over" }> };

/** 終局した対局の結果。 */
export function GameResult({ over }: Props) {
  const isClosing = !over.engineClosed && over.closeFailure === null;

  return (
    <div className="play-view">
      <div role="status">
        <p>対局が終了しました</p>
        <div className="play-view__headline">
          <h3 className="play-view__heading">{gameResultLabel(over)}</h3>
          <span>{gameResultSummary(over)}</span>
        </div>
      </div>
      <UnrecordedMovesNote />
      <RulingFailureNote reason={over.rulingFailure} />
      {over.closeFailure !== null && (
        <PlayProblem>
          エンジンを終了できませんでした（{over.closeFailure}
          ）。次の対局を始めるときに、もう一度終了します。
        </PlayProblem>
      )}
      <RecordElsewhereNote isOver />
      {isClosing && <p className="play-view__sub">終局の処理をしています</p>}
      <div>
        <Button onClick={() => closeResult(over.gameId)}>結果を閉じる</Button>
      </div>
      <GameInfo players={over} />
    </div>
  );
}
