import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { DEFAULT_HANDICAP } from "@/entities/kifu/model/handicap";
import { inspectPosition } from "@/entities/position/lib/inspectPosition";
import { stateFromPreset } from "@/entities/position/lib/positionDraft";
import type { StudyPosition } from "@/entities/study-positions/model/types";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";
import { usePositionDraft } from "@/features/position-editor/model/usePositionDraft";
import { useSeedChoice } from "@/features/position-editor/model/useSeedChoice";
import EditorCreateForm from "@/features/position-editor/ui/EditorCreateForm";
import EditorNotice from "@/features/position-editor/ui/EditorNotice";
import EditorSeed from "@/features/position-editor/ui/EditorSeed";
import EditorStudyPicker from "@/features/position-editor/ui/EditorStudyPicker";
import EditorTable from "@/features/position-editor/ui/EditorTable";
import "@/features/position-editor/ui/PositionEditor.scss";

export type EditorFace = "board" | "study";

type PositionEditorProps = {
  face: EditorFace;
  onFaceChange: (face: EditorFace) => void;
  /** 別のタブを表示しているかどうか。`true` の場合は、選択している駒を解除する。編集中の局面は保持する */
  hidden?: boolean;
  /** 棋譜の作成を開始した時点と完了した時点で呼び出す。`true` の間は、呼び出し側でも閉じないようにする */
  onSubmittingChange?: (submitting: boolean) => void;
  initialDir?: string;
  onCreated?: (absPath: string) => void;
  /** 編集した局面があるかどうかが変わった時点で呼び出す */
  onDirtyChange?: (dirty: boolean) => void;
  onClose?: () => void;
  studyPositions?: StudyPosition[];
};

function PositionEditor({
  face,
  onFaceChange,
  hidden = false,
  studyPositions = [],
  initialDir,
  onCreated = () => undefined,
  onDirtyChange,
  onClose = () => undefined,
  onSubmittingChange,
}: PositionEditorProps) {
  const draft = usePositionDraft(() => stateFromPreset(DEFAULT_HANDICAP));
  const { state, held, release, isDirty } = draft;
  const showBoard = () => onFaceChange("board");
  const seed = useSeedChoice(draft, showBoard);
  const handicapToWrite = isDirty ? null : seed.handicap;
  const inspection = useMemo(() => inspectPosition(state), [state]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const isStudyFace = face === "study";

  if (hidden && held !== null) release();

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const reportSubmitting = (submitting: boolean) => {
    setIsSubmitting(submitting);
    onSubmittingChange?.(submitting);
  };

  const openStudyPositions = () => {
    release();
    onFaceChange("study");
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || isImeComposing(event.nativeEvent) || !isUnmodified(event)) return;
    if (isSubmitting) {
      event.preventDefault();
    } else if (seed.pending !== null) {
      return;
    } else if (held !== null) {
      event.preventDefault();
      release();
    } else if (isStudyFace) {
      event.preventDefault();
      showBoard();
    }
  };

  return (
    <div className="pos-editor" tabIndex={-1} hidden={hidden} onKeyDown={handleKeyDown}>
      {isStudyFace && (
        <EditorStudyPicker
          positions={studyPositions}
          onPick={seed.chooseStudyPosition}
          onBack={showBoard}
        />
      )}
      <div
        className={`pos-editor__main${isSubmitting ? " is-busy" : ""}`}
        inert={isSubmitting}
        hidden={isStudyFace}
      >
        <EditorSeed
          handicap={seed.handicap}
          onPickHandicap={seed.chooseHandicap}
          onOpenStudyPositions={openStudyPositions}
        />
        <EditorTable draft={draft} illegalSquares={inspection.illegalSquares} />
      </div>

      <div className="pos-editor__side" hidden={isStudyFace}>
        <EditorNotice issues={inspection.issues} />
        <EditorCreateForm
          state={state}
          handicap={handicapToWrite}
          initialDir={initialDir}
          onCreated={onCreated}
          onCancel={onClose}
          onSubmittingChange={reportSubmitting}
        />
      </div>

      {seed.pending && (
        <ConfirmDialog
          title="組んだ局面は保存されません。"
          subtitle={`${seed.pending.name}を載せると、いま組んでいる局面は削除されます。`}
          confirmLabel="捨てる"
          cancelLabel="組み続ける"
          onConfirm={seed.confirm}
          onCancel={seed.cancel}
        />
      )}
    </div>
  );
}

export default PositionEditor;
