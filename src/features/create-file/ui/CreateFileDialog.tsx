import { useState } from "react";
import { useStudyPositions } from "@/entities/study-positions/model/useStudyPositions";
import { useUnsavedInput } from "@/shared/lib/pendingWork";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";
import Modal from "@/shared/ui/Modal";
import { PageHead } from "@/shared/ui/page-head/PageHead";
import { unsavedWorkName } from "@/features/create-file/lib/unsavedWork";
import { useOpenCreatedKifu } from "@/features/create-file/model/useOpenCreatedKifu";
import CreateFileTabs, { type CreateFileTab } from "@/features/create-file/ui/CreateFileTabs";
import KifuImportForm from "@/features/create-file/ui/KifuImportForm";
import PositionEditor, { type EditorFace } from "@/features/position-editor";
import "@/features/create-file/ui/CreateFileDialog.scss";

type Props = {
  initialDir: string | undefined;
  initialTab: CreateFileTab;
  /** 最初に盤に表示する課題局面の SFEN */
  initialSfen: string | undefined;
  /** 作成しないで閉じた場合に表示する画面の名前。作業画面の場合は `undefined` */
  backTo: string | undefined;
  onBack: () => void;
  /** 作成した棋譜を開いた後に呼び出す */
  onDone: () => void;
};

export default function CreateFileDialog({
  initialDir,
  initialTab,
  initialSfen,
  backTo,
  onBack,
  onDone,
}: Props) {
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
    onBack();
  };

  const selectTab = (next: CreateFileTab, by: "press" | "arrow") => {
    if (next === face) return;
    setFocusImportOnShow(by === "press");
    setFace(next);
  };

  const handleCreated = (absPath: string) => {
    openCreatedKifu(absPath);
    onDone();
  };

  return (
    <Modal onClose={requestClose} label="棋譜を作成" variant="page">
      <div className="create-file">
        <PageHead
          title="棋譜を作成"
          onBack={requestClose}
          backTo={backTo}
          aside={<CreateFileTabs selected={tab} disabled={isBusy} onSelect={selectTab} />}
        />

        <div className="create-file__body">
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
            initialSfen={initialSfen}
            onCreated={handleCreated}
            onDirtyChange={setIsPositionEdited}
            onClose={requestClose}
            onSubmittingChange={setIsEditorBusy}
          />
        </div>

        {isConfirmingClose && (
          <ConfirmDialog
            title="作成を中止しますか？"
            subtitle={`${unsaved}と、入力した内容がなくなります。`}
            confirmLabel="中止"
            cancelLabel="作成を続ける"
            onConfirm={onBack}
            onCancel={() => setIsConfirmingClose(false)}
          />
        )}
      </div>
    </Modal>
  );
}
