import { useGameRecord, useRecordOnBoard } from "@/features/game-record";
import Button from "@/shared/ui/Button/Button";
import { PlayProblem } from "@/widgets/play-view/ui/PlayProblem";

/** 対局中の、記録先への書き込みの失敗。失敗していない場合は、何も表示しない。 */
export function RecordFailureNote() {
  const { record } = useGameRecord();
  if (record === null || record.failure === null) return null;

  return (
    <PlayProblem>
      {record.rewrites
        ? `対局の棋譜に書けませんでした（${record.failure}）。次の手で、抜けた手から書き直します。`
        : `対局の棋譜に書けませんでした（${record.failure}）。この後の手は棋譜に書きません。`}
    </PlayProblem>
  );
}

/** 終局した対局の、棋譜に残っていない指し手の案内。次の手がないので、書き直しを案内しない。 */
export function UnrecordedMovesNote() {
  const { record } = useGameRecord();
  const failure = record?.failure ?? null;

  return (
    failure !== null && <PlayProblem>対局の棋譜に書けていない手があります（{failure}）</PlayProblem>
  );
}

/** 盤が記録先ではない棋譜を表示していることの案内と、記録先を開くボタン。 */
export function RecordElsewhereNote({ isOver }: { isOver: boolean }) {
  const { elsewhere, openRecord } = useRecordOnBoard();
  if (!elsewhere) return null;

  return (
    <div className="play-view__row" role="status">
      盤は別の棋譜を開いています。{!isOver && "指し手は対局の棋譜に書き続けます。"}
      <Button size="sm" onClick={openRecord}>
        対局の棋譜を開く
      </Button>
    </div>
  );
}
