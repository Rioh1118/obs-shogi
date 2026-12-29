import { useState } from "react";
import Modal from "@/shared/ui/Modal";
import ModalFoot from "@/shared/ui/ModalFoot";
import ModalHead from "@/shared/ui/ModalHead";
import Button from "@/shared/ui/Button/Button";
import { FsErrorView, type FsError } from "@/entities/file-tree";
import { useCopyText } from "@/shared/lib/useCopyText";
import "@/features/kifu-read-error/ui/KifuReadErrorDialog.scss";

function buildClipboardText(error: FsError): string {
  const lines = [`[棋譜読み込みエラー]`, `code: ${error.code}`, `message: ${error.message}`];
  if (error.path) lines.push(`file: ${error.path}`);
  if (error.cause) lines.push(`\ncause:\n${error.cause}`);
  return lines.join("\n");
}

type Props = {
  error: FsError | null;
  onDismiss: () => void;
};

/** 棋譜を開けなかった原因を表示するダイアログ。 */
export function KifuReadErrorDialog({ error, onDismiss }: Props) {
  const [copiedError, setCopiedError] = useState<FsError | null>(null);
  const copy = useCopyText();

  if (!error) return null;

  const fileName = error.path?.split(/[/\\]/).pop() ?? null;

  const handleCopy = async () => {
    if (!(await copy(buildClipboardText(error), "エラーをコピーできませんでした"))) return;
    setCopiedError(error);
    setTimeout(() => setCopiedError(null), 2000);
  };

  return (
    <Modal
      onClose={onDismiss}
      label="棋譜を開けませんでした"
      variant="dialog"
      size="sm"
      scroll="none"
      closeOnEsc
      closeOnOverlay
    >
      <div className="kifuReadError">
        <ModalHead title="棋譜を開けませんでした" description={fileName} />

        <div className="kifuReadError__body">
          <FsErrorView error={error} />
        </div>

        <ModalFoot>
          <Button onClick={() => void handleCopy()}>
            {copiedError === error ? "コピーしました" : "エラーをコピー"}
          </Button>
          <Button onClick={onDismiss}>閉じる</Button>
        </ModalFoot>
      </div>
    </Modal>
  );
}
