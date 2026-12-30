import { useState } from "react";
import { editKeybindingsFile } from "@/entities/keybinding";
import { WRITE_FAILURE_TEXT } from "@/features/settings/lib/keybindingWriteFailure";
import Button from "@/shared/ui/Button/Button";
import Modal from "@/shared/ui/Modal";
import { DialogContent } from "@/shared/ui/DialogContent";
import "@/features/settings/ui/keybindings-tab/RecordKey.scss";

const TITLE = "すべての割り当てを初期値に戻しますか？";

type Props = {
  changedCount: number;
  onClose: () => void;
};

export function ResetAllDialog({ changedCount, onClose }: Props) {
  const [busy, setBusy] = useState(false);
  const [writeFailed, setWriteFailed] = useState(false);

  const reset = async () => {
    if (busy) return;
    setBusy(true);
    setWriteFailed(false);
    const result = await editKeybindingsFile({ kind: "resetAll" });
    setBusy(false);
    if (result.kind === "failed") setWriteFailed(true);
    else onClose();
  };

  return (
    <Modal onClose={onClose} label={TITLE} size="sm" scroll="none">
      <DialogContent
        title={TITLE}
        actions={
          <>
            <Button onClick={onClose}>キャンセル</Button>
            <Button tone="primary" onClick={() => void reset()} isLoading={busy}>
              初期値に戻す
            </Button>
          </>
        }
      >
        <div className="resetKeys">
          <p>変更した {changedCount} 件の操作が初期値のキーに戻ります。</p>
          <div className="resetKeys__alert" role="alert">
            {writeFailed && WRITE_FAILURE_TEXT}
          </div>
        </div>
      </DialogContent>
    </Modal>
  );
}
