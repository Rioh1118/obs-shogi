import { useCallback, useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import type { JKFState } from "@/entities/kifu/model/jkf";
import { stateToSfen } from "@/entities/position/lib/positionDraft";
import type { StudyPosition } from "@/entities/study-positions/model/types";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";
import Modal from "@/shared/ui/Modal";
import PositionEditor, { type EditorFace } from "@/features/position-editor/ui/PositionEditor";

export function EditorInModal({
  studyPositions = [],
  onClose = () => undefined,
}: {
  studyPositions?: StudyPosition[];
  onClose?: () => void;
}) {
  const [face, setFace] = useState<EditorFace>("board");
  const [isDirty, setIsDirty] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmingClose, setConfirmingClose] = useState(false);

  const requestClose = useCallback(() => {
    if (isSubmitting) return;
    if (isDirty) {
      setConfirmingClose(true);
      return;
    }
    onClose();
  }, [isDirty, isSubmitting, onClose]);

  return (
    <Modal onClose={requestClose} label="棋譜を作成" variant="workspace" size="xl">
      <PositionEditor
        face={face}
        onFaceChange={setFace}
        studyPositions={studyPositions}
        onDirtyChange={setIsDirty}
        onSubmittingChange={setIsSubmitting}
        onClose={requestClose}
      />
      {confirmingClose && (
        <ConfirmDialog
          title="組んだ局面は保存されません。"
          subtitle="閉じると削除されます。"
          confirmLabel="捨てる"
          cancelLabel="閉じない"
          onConfirm={() => {
            setConfirmingClose(false);
            onClose();
          }}
          onCancel={() => setConfirmingClose(false)}
        />
      )}
    </Modal>
  );
}

function studyPosition(sfen: string): StudyPosition {
  return {
    id: "editor-seed",
    sfen,
    label: "題材",
    description: "",
    state: "inbox",
    tags: [],
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  };
}

export function renderSeeded(state: JKFState) {
  render(<EditorInModal studyPositions={[studyPosition(stateToSfen(state))]} />);
  fireEvent.click(screen.getByRole("button", { name: "課題局面から…" }));

  const row = document.querySelector<HTMLElement>(".pos-editor__picker-row");
  if (!row) throw new Error("題材の行が無い（SFEN が読めていない可能性がある）");
  fireEvent.click(row);
  fireEvent.click(row, { detail: 2 });
}
