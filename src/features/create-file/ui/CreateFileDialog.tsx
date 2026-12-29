import { useState } from "react";
import { useStudyPositions } from "@/entities/study-positions/model/useStudyPositions";
import { useUnsavedInput } from "@/shared/lib/pendingWork";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";
import Modal from "@/shared/ui/Modal";
import ModalHead from "@/shared/ui/ModalHead";
import { unsavedWorkName } from "@/features/create-file/lib/unsavedWork";
import { useOpenCreatedKifu } from "@/features/create-file/model/useOpenCreatedKifu";
import CreateFileTabs, { type CreateFileTab } from "@/features/create-file/ui/CreateFileTabs";
import KifuImportForm from "@/features/create-file/ui/KifuImportForm";
import PositionEditor, { type EditorFace } from "@/features/position-editor";
import "@/features/create-file/ui/CreateFileModal.scss";

type Props = {
  initialDir: string | undefined;
  initialTab: CreateFileTab;
  closeModal: () => void;
};

export default function CreateFileDialog({ initialDir, initialTab, closeModal }: Props) {
  const { state: studyState } = useStudyPositions();
  const openCreatedKifu = useOpenCreatedKifu();

  const [face, setFace] = useState<EditorFace | "import">(initialTab);
  const tab: CreateFileTab = face === "import" ? "import" : "board";
  const [focusImportOnShow, setFocusImportOnShow] = useState(true);

  const [isEditorBusy, setIsEditorBusy] = useState(false);
  const [isImportBusy, setIsImportBusy] = useState(false);
  const isBusy = isEditorBusy || isImportBusy;

  const [isPositionEdited, setIsPositionEdited] = useState(false);
  const [isTextPasted, setIsTextPasted] = useState(false);
  const unsaved = unsavedWorkName({ position: isPositionEdited, text: isTextPasted });
  useUnsavedInput(unsaved);

  const [isConfirmingClose, setIsConfirmingClose] = useState(false);

  const requestClose = () => {
    if (isBusy) return;
    if (unsaved !== null) {
      setIsConfirmingClose(true);
      return;
    }
    closeModal();
  };

  const selectTab = (next: CreateFileTab, by: "press" | "arrow") => {
    if (next === face) return;
    setFocusImportOnShow(by === "press");
    setFace(next);
  };

  const handleCreated = (absPath: string) => {
    openCreatedKifu(absPath);
    closeModal();
  };

  return (
    <Modal onClose={requestClose} label="棋譜を作成" variant="workspace" size="xl" scroll="none">
      <div className="create-file-modal">
        <ModalHead title="棋譜を作成" />
        <CreateFileTabs selected={tab} disabled={isBusy} onSelect={selectTab} />

        <div className="create-file-modal__body">
          <KifuImportForm
            hidden={tab !== "import"}
            focusOnShow={focusImportOnShow}
            onCreated={handleCreated}
            onCancel={requestClose}
            dirPath={initialDir ?? ""}
            onSubmittingChange={setIsImportBusy}
            onDirtyChange={setIsTextPasted}
          />
          <PositionEditor
            face={face === "import" ? "board" : face}
            hidden={tab === "import"}
            onFaceChange={setFace}
            studyPositions={studyState.positions}
            initialDir={initialDir}
            onCreated={handleCreated}
            onDirtyChange={setIsPositionEdited}
            onClose={requestClose}
            onSubmittingChange={setIsEditorBusy}
          />
        </div>

        {isConfirmingClose && (
          <ConfirmDialog
            title={`${unsaved}は保存されません。`}
            subtitle="閉じると削除されます。"
            confirmLabel="捨てる"
            cancelLabel="閉じない"
            onConfirm={() => closeModal()}
            onCancel={() => setIsConfirmingClose(false)}
          />
        )}
      </div>
    </Modal>
  );
}
