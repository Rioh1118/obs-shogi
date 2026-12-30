import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { HANDICAP_PRESETS } from "@/entities/kifu/model/handicap";
import { inspectPosition } from "@/entities/position/lib/inspectPosition";
import type { StudyPosition } from "@/entities/study-positions/model/types";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";
import { usePositionDraft } from "@/features/position-editor/model/usePositionDraft";
import { openingSeed, useSeedChoice } from "@/features/position-editor/model/useSeedChoice";
import EditorCreateForm from "@/features/position-editor/ui/EditorCreateForm";
import EditorNotice from "@/features/position-editor/ui/EditorNotice";
import EditorSeed from "@/features/position-editor/ui/EditorSeed";
import EditorStudyPicker from "@/features/position-editor/ui/EditorStudyPicker";
import EditorTable from "@/features/position-editor/ui/EditorTable";
import "@/features/position-editor/ui/PositionEditor.scss";

export type EditorFace = "board" | "study";

type Seed = ReturnType<typeof openingSeed>;

function seedName({ handicap, studySfen }: Seed, studyPositions: StudyPosition[]): string {
  if (studySfen === null) {
    return HANDICAP_PRESETS.find((preset) => preset.value === handicap)?.label ?? "";
  }
  const label = studyPositions.find((position) => position.sfen === studySfen)?.label;
  return label ? `課題局面: ${label}` : "課題局面";
}

type PositionEditorProps = {
  face: EditorFace;
  onFaceChange: (face: EditorFace) => void;
  /** 別のタブを表示しているかどうか。`true` の場合は、選択している駒を解除する。編集中の局面は保持する */
  hidden?: boolean;
  /** 棋譜の作成を開始した時点と完了した時点で呼び出す。`true` の間は、呼び出し側でも閉じないようにする */
  onSubmittingChange?: (submitting: boolean) => void;
  initialDir?: string;
  /** 最初に盤に表示する課題局面の SFEN。ない場合と、読み取れない場合は、平手を表示する */
  initialSfen?: string;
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
  initialSfen,
  onCreated = () => undefined,
  onDirtyChange,
  onClose = () => undefined,
  onSubmittingChange,
}: PositionEditorProps) {
  const [opened] = useState(() => openingSeed(initialSfen));
  const draft = usePositionDraft(() => opened.state);
  const { state, held, release, isDirty } = draft;
  const showBoard = () => onFaceChange("board");
  const seed = useSeedChoice(opened, draft, showBoard);
  const handicapToWrite = isDirty ? null : seed.chosen.handicap;
  const inspection = useMemo(() => inspectPosition(state), [state]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const isStudyFace = face === "study";

  if (hidden && held !== null) release();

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

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  return (
    <div
      className="pos-editor"
      tabIndex={-1}
      hidden={hidden}
      onKeyDown={handleKeyDown}
      data-initial-focus={hidden ? undefined : ""}
    >
      {isStudyFace && (
        <EditorStudyPicker
          positions={studyPositions}
          onPick={(position) => seed.chooseStudyPosition(position.sfen)}
          onBack={showBoard}
        />
      )}
      <div className="pos-editor__main" inert={isSubmitting} hidden={isStudyFace}>
        <EditorSeed
          handicap={handicapToWrite}
          positionName={isDirty ? "編集した局面" : seedName(seed.chosen, studyPositions)}
          turn={state.color}
          onPickHandicap={seed.chooseHandicap}
          onOpenStudyPositions={openStudyPositions}
          onChangeTurn={draft.changeTurn}
        />
        <EditorTable draft={draft} illegalSquares={inspection.illegalSquares} />
      </div>

      <div className="pos-editor__side" hidden={isStudyFace}>
        <EditorNotice issues={inspection.issues} />
        <EditorCreateForm
          state={state}
          handicap={handicapToWrite}
          initialDir={initialDir}
          saveDirMemory={initialSfen ? "study_position" : "create_file"}
          onCreated={onCreated}
          onCancel={onClose}
          onSubmittingChange={reportSubmitting}
        />
      </div>

      {seed.pending && (
        <ConfirmDialog
          title="組んだ局面を置き換えますか？"
          subtitle={`動かした駒の配置がなくなり、「${seedName(seed.pending, studyPositions)}」の局面になります。`}
          confirmLabel="置き換える"
          onConfirm={seed.confirm}
          onCancel={seed.cancel}
        />
      )}
    </div>
  );
}

export default PositionEditor;
