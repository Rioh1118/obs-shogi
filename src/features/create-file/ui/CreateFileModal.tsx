import Modal from "@/shared/ui/Modal";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";
import ModalHead from "@/shared/ui/ModalHead";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { useCallback, useState, type KeyboardEvent } from "react";
import { useStudyPositions } from "@/entities/study-positions/model/useStudyPositions";
import PositionEditor, { type EditorFace } from "@/features/position-editor";
import KifuImportForm from "@/features/create-file/ui/KifuImportForm";
import "@/features/create-file/ui/CreateFileModal.scss";
import { useUnsavedInput } from "@/shared/lib/pendingWork";
import { moveRovingFocus } from "@/shared/lib/rovingFocus";
import { useOpenCreatedKifu } from "@/features/create-file/model/useOpenCreatedKifu";

type Face = EditorFace | "import";

function CreateFileFace({ closeModal }: { closeModal: () => void }) {
  const { params } = useURLParams();
  const { state: studyState } = useStudyPositions();
  const [face, setFace] = useState<Face>(params.tab === "import" ? "import" : "board");
  const [editorBusy, setEditorBusy] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const isSubmitting = editorBusy || importBusy;

  const [editorDirty, setEditorDirty] = useState(false);
  const [importDirty, setImportDirty] = useState(false);

  useUnsavedInput(editorDirty || importDirty ? discardedName(editorDirty, importDirty) : null);

  const [confirmingClose, setConfirmingClose] = useState(false);

  const requestClose = useCallback(() => {
    if (isSubmitting) return;
    if (editorDirty || importDirty) {
      setConfirmingClose(true);
      return;
    }
    closeModal();
  }, [closeModal, isSubmitting, editorDirty, importDirty]);

  const [focusImportOnShow, setFocusImportOnShow] = useState(true);

  const selectFace = (next: Face, byArrow: boolean) => {
    if (next === face) return;
    setFocusImportOnShow(!byArrow);
    setFace(next);
  };

  const handleTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = moveRovingFocus(e, "tab");
    if (next !== null) selectFace(next === 0 ? "board" : "import", true);
  };

  const openCreatedKifu = useOpenCreatedKifu();

  const handleCreated = (absPath: string) => {
    openCreatedKifu(absPath);
    closeModal();
  };

  const handleConfirmClose = () => {
    setConfirmingClose(false);
    closeModal();
  };

  return (
    <Modal onClose={requestClose} label="棋譜を作成" variant="workspace" size="xl" scroll="none">
      <div className="create-file-modal">
        <ModalHead title="棋譜を作成" />

        <div
          className="create-file-modal__tabs"
          role="tablist"
          aria-label="棋譜を作成"
          onKeyDown={handleTabKeyDown}
        >
          <button
            type="button"
            role="tab"
            aria-selected={face !== "import"}
            tabIndex={face !== "import" ? 0 : -1}
            className={`create-file-modal__tab ${face !== "import" ? "is-active" : ""}`}
            disabled={isSubmitting}
            title={isSubmitting ? "作成中は切り替えられません" : undefined}
            onClick={() => selectFace("board", false)}
          >
            作成
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={face === "import"}
            tabIndex={face === "import" ? 0 : -1}
            className={`create-file-modal__tab ${face === "import" ? "is-active" : ""}`}
            disabled={isSubmitting}
            title={isSubmitting ? "作成中は切り替えられません" : undefined}
            onClick={() => selectFace("import", false)}
          >
            インポート
          </button>
        </div>

        <div className="create-file-modal__body">
          <KifuImportForm
            hidden={face !== "import"}
            focusOnShow={focusImportOnShow}
            onCreated={handleCreated}
            onCancel={requestClose}
            dirPath={params.dir || ""}
            onSubmittingChange={setImportBusy}
            onDirtyChange={setImportDirty}
          />
          <PositionEditor
            face={face === "import" ? "board" : face}
            hidden={face === "import"}
            onFaceChange={setFace}
            studyPositions={studyState.positions}
            initialDir={params.dir || undefined}
            onCreated={handleCreated}
            onDirtyChange={setEditorDirty}
            onClose={requestClose}
            onSubmittingChange={setEditorBusy}
          />
        </div>

        {confirmingClose && (
          <ConfirmDialog
            title={`${discardedName(editorDirty, importDirty)}は保存されません。`}
            subtitle="閉じると削除されます。"
            confirmLabel="捨てる"
            cancelLabel="閉じない"
            onConfirm={handleConfirmClose}
            onCancel={() => setConfirmingClose(false)}
          />
        )}
      </div>
    </Modal>
  );
}

function discardedName(editorDirty: boolean, importDirty: boolean): string {
  if (editorDirty && importDirty) return "組んだ局面と貼った棋譜";
  if (importDirty) return "貼った棋譜";
  return "組んだ局面";
}

function CreateFileModal() {
  const { params, closeModal } = useURLParams();
  const isOpen = params.modal === "create-file";
  return isOpen ? <CreateFileFace closeModal={closeModal} /> : null;
}

export default CreateFileModal;
