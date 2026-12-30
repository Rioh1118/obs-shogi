import { useFileTree } from "@/entities/file-tree";
import { useGameRecord, useRecordOnBoard } from "@/features/game-record";
import Button from "@/shared/ui/Button/Button";
import { recordPathLabel } from "@/widgets/play-view/lib/recordPath";
import { PlayProblem } from "@/widgets/play-view/ui/PlayProblem";

/** 対局中の、記録先への書き込みの失敗。失敗していない場合は、何も表示しない。 */
export function RecordFailureNote() {
  const { record } = useGameRecord();
  if (record === null || record.failure === null) return null;

  return (
    <PlayProblem>
      {record.rewrites
        ? `記録先の棋譜に書けませんでした（${record.failure}）。次の手で、抜けた手から書き直します。`
        : `記録先の棋譜に書けませんでした（${record.failure}）。この後の手は棋譜に書きません。`}
    </PlayProblem>
  );
}

/** 終局した対局の、棋譜に残っていない指し手の案内。次の手がないので、書き直しを案内しない。 */
export function UnrecordedMovesNote() {
  const { record } = useGameRecord();
  const failure = record?.failure ?? null;

  return (
    failure !== null && (
      <PlayProblem>記録先の棋譜に書けていない手があります（{failure}）</PlayProblem>
    )
  );
}

/** 盤が記録先ではない棋譜を表示していることの案内と、記録先を開くボタン。 */
export function RecordElsewhereNote({ isOver }: { isOver: boolean }) {
  const { elsewhere, openRecord } = useRecordOnBoard();
  if (!elsewhere) return null;

  return (
    <div className="play-view__row" role="status">
      盤は別の棋譜を開いています。{!isOver && "対局の手は記録先に書き続けます。"}
      <Button size="sm" onClick={openRecord}>
        記録先を開く
      </Button>
    </div>
  );
}

export function RecordPath() {
  const { record } = useGameRecord();
  const { fileTree } = useFileTree();
  const absPath = record?.absPath ?? null;
  if (absPath === null) return null;

  return (
    <p className="play-view__row">
      <span className="play-view__label">記録先</span>
      <span className="play-view__path" title={absPath}>
        {recordPathLabel(absPath, fileTree?.path ?? null)}
      </span>
    </p>
  );
}
