import { useEffect, useState } from "react";
import Modal from "@/shared/ui/Modal";
import ModalFoot from "@/shared/ui/ModalFoot";
import ModalHead from "@/shared/ui/ModalHead";
import Button from "@/shared/ui/Button/Button";
import { FsErrorView, type FsError } from "@/entities/file-tree";
import { useCopyText } from "@/shared/lib/useCopyText";
import "@/features/kifu-read-error/ui/KifuReadErrorDialog.scss";

type Props = {
  error: FsError | null;
  onDismiss: () => void;
};

function buildClipboardText(error: FsError): string {
  const lines = [`[棋譜読み込みエラー]`, `code: ${error.code}`, `message: ${error.message}`];
  if (error.path) lines.push(`file: ${error.path}`);
  if (error.cause) lines.push(`\ncause:\n${error.cause}`);
  return lines.join("\n");
}

/**
 * 棋譜を開けなかったことを伝える。
 *
 * 失敗そのものの見せ方は `FsErrorView` が持つ。ここが足すのは「棋譜を開こうとして
 * 失敗した」という文脈だけ。`io` や `permission_denied` は code だけでは
 * 何をしていて失敗したのかが分からない。
 */
export function KifuReadErrorDialog({ error, onDismiss }: Props) {
  const [copied, setCopied] = useState(false);
  const copy = useCopyText();

  useEffect(() => {
    if (error) setCopied(false);
  }, [error]);

  if (!error) return null;

  const fileName = error.path ? (error.path.split(/[/\\]/).pop() ?? error.path) : null;

  const handleCopy = async () => {
    if (!(await copy(buildClipboardText(error), "エラーをコピーできませんでした"))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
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
        {/* どのファイルで起きたか。パスの全体は FsErrorView が出す */}
        <ModalHead title="棋譜を開けませんでした" description={fileName} />

        <div className="kifuReadError__body">
          <FsErrorView error={error} />
        </div>

        <ModalFoot>
          <Button onClick={() => void handleCopy()}>
            {copied ? "コピーしました" : "エラーをコピー"}
          </Button>
          <Button onClick={onDismiss}>閉じる</Button>
        </ModalFoot>
      </div>
    </Modal>
  );
}
