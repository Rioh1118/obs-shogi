import { Color } from "@/shared/lib/shogi/values";
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { DEFAULT_HANDICAP, type HandicapPreset } from "@/entities/kifu/model/handicap";
import { inspectPosition } from "@/entities/position/lib/inspectPosition";
import {
  pieceAt,
  stateFromPreset,
  stateFromSfen,
  type Square,
} from "@/entities/position/lib/positionDraft";
import type { StudyPosition } from "@/entities/study-positions/model/types";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";
import { usePositionDraft } from "@/features/position-editor/model/usePositionDraft";
import EditorBoard from "@/features/position-editor/ui/EditorBoard";
import EditorGhost from "@/features/position-editor/ui/EditorGhost";
import EditorCreateForm from "@/features/position-editor/ui/EditorCreateForm";
import EditorNotice from "@/features/position-editor/ui/EditorNotice";
import EditorSeed from "@/features/position-editor/ui/EditorSeed";
import EditorStand from "@/features/position-editor/ui/EditorStand";
import EditorStudyPicker from "@/features/position-editor/ui/EditorStudyPicker";
import EditorTurn from "@/features/position-editor/ui/EditorTurn";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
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
  const {
    state,
    held,
    pressSquare,
    pressStand,
    flipSquare,
    toggleTurn,
    release,
    loadSeed,
    isDirty,
  } = usePositionDraft(() => stateFromPreset(DEFAULT_HANDICAP));

  const [isSubmitting, setIsSubmitting] = useState(false);

  const [pending, setPending] = useState<{ subtitle: string; run: () => void } | null>(null);

  const [hovered, setHovered] = useState<Square | null>(null);

  const [handicap, setHandicap] = useState<HandicapPreset | null>(DEFAULT_HANDICAP);

  const inspection = useMemo(() => inspectPosition(state), [state]);

  const heldPiece =
    held === null
      ? null
      : held.from === "hand"
        ? { kind: held.kind, color: held.color }
        : pieceAt(state, held.sq);

  const onStudyFace = face === "study";

  const handicapForOutput = isDirty ? null : handicap;

  const reportSubmitting = useCallback(
    (submitting: boolean) => {
      setIsSubmitting(submitting);
      onSubmittingChange?.(submitting);
    },
    [onSubmittingChange],
  );

  const confirmIfDirty = useCallback(
    (subtitle: string, run: () => void) => {
      if (!isDirty) {
        run();
        return;
      }
      setPending({ subtitle, run });
    },
    [isDirty],
  );

  const pickHandicap = useCallback(
    (preset: HandicapPreset) => {
      confirmIfDirty("別の手合割を載せると、いま組んでいる局面は削除されます。", () => {
        loadSeed(stateFromPreset(preset));
        setHandicap(preset);
      });
    },
    [confirmIfDirty, loadSeed],
  );

  const openStudyPositions = useCallback(() => {
    release();
    onFaceChange("study");
  }, [release, onFaceChange]);

  const pickStudyPosition = useCallback(
    (position: StudyPosition) => {
      const seed = stateFromSfen(position.sfen);
      if (!seed) return;

      confirmIfDirty("この課題局面を載せると、いま組んでいる局面は削除されます。", () => {
        loadSeed(seed);
        setHandicap(null);
        onFaceChange("board");
      });
    },
    [confirmIfDirty, loadSeed, onFaceChange],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isImeComposing(event.nativeEvent) || !isUnmodified(event))
        return;

      if (isSubmitting) {
        event.preventDefault();
        return;
      }
      if (pending !== null) return;
      if (held !== null) {
        event.preventDefault();
        release();
        return;
      }
      if (face === "study") {
        event.preventDefault();
        onFaceChange("board");
        return;
      }
    },
    [isSubmitting, pending, held, face, release, onFaceChange],
  );

  const handleConfirm = () => {
    if (pending === null) return;
    setPending(null);
    pending.run();
  };

  useEffect(() => {
    if (hidden) release();
  }, [hidden, release]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  return (
    <div className="pos-editor" tabIndex={-1} hidden={hidden} onKeyDown={handleKeyDown}>
      {onStudyFace && (
        <EditorStudyPicker
          positions={studyPositions}
          onPick={pickStudyPosition}
          onBack={() => onFaceChange("board")}
        />
      )}
      <div
        className={`pos-editor__main${isSubmitting ? " is-busy" : ""}`}
        inert={isSubmitting}
        hidden={onStudyFace}
      >
        <EditorSeed
          handicap={handicap}
          onPickHandicap={pickHandicap}
          onOpenStudyPositions={openStudyPositions}
        />

        <div className="pos-editor__position">
          <div className="pos-editor__table">
            <EditorStand
              state={state}
              color={Color.White}
              held={held}
              hovered={hovered}
              onPressStand={pressStand}
            />
            <EditorTurn color={state.color} onToggle={toggleTurn} />
            <EditorBoard
              state={state}
              held={held}
              hovered={hovered}
              illegalSquares={inspection.illegalSquares}
              onPressSquare={pressSquare}
              onFlipSquare={flipSquare}
              onHoverSquare={setHovered}
            />
            <EditorStand
              state={state}
              color={Color.Black}
              held={held}
              hovered={hovered}
              onPressStand={pressStand}
            />
          </div>
        </div>

        {heldPiece && <EditorGhost kind={heldPiece.kind} color={heldPiece.color} />}
      </div>

      <div className="pos-editor__side" hidden={onStudyFace}>
        <EditorNotice issues={inspection.issues} />
        <EditorCreateForm
          state={state}
          handicap={handicapForOutput}
          initialDir={initialDir}
          onCreated={onCreated}
          onCancel={onClose}
          isSubmitting={isSubmitting}
          onSubmittingChange={reportSubmitting}
        />
      </div>

      {pending && (
        <ConfirmDialog
          title="組んだ局面は保存されません。"
          subtitle={pending.subtitle}
          confirmLabel="捨てる"
          cancelLabel="組み続ける"
          onConfirm={handleConfirm}
          onCancel={() => setPending(null)}
        />
      )}
    </div>
  );
}

export default PositionEditor;
