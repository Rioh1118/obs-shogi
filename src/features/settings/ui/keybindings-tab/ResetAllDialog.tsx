import { useState } from "react";
import { editKeybindingsFile } from "@/entities/keybinding";
import Button from "@/shared/ui/Button/Button";
import Modal from "@/shared/ui/Modal";
import ModalFoot from "@/shared/ui/ModalFoot";
import ModalHead from "@/shared/ui/ModalHead";
import { WRITE_FAILED_TEXT } from "@/features/settings/ui/keybindings-tab/RecordKeyDialog";
import "@/features/settings/ui/keybindings-tab/RecordKeyDialog.scss";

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
      <div className="recordKey">
        <ModalHead title={TITLE} />
        <div className="recordKey__body">
          <p className="recordKey__now">
            変更した {changedCount} 件の操作が初期値のキーに戻ります。
          </p>
          <div className="recordKey__alert" role="alert">
            {writeFailed && WRITE_FAILED_TEXT}
          </div>
        </div>
        <ModalFoot>
          <Button onClick={onClose}>キャンセル</Button>
          <Button tone="primary" onClick={() => void reset()} isLoading={busy}>
            初期値に戻す
          </Button>
        </ModalFoot>
      </div>
    </Modal>
  );
}
