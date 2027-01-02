import type { ReactNode } from "react";
import { isOperationAlreadyCommitted, type FileTreeFailure } from "@/entities/file-tree";
import Modal from "@/shared/ui/Modal";

type Props = {
  failure: FileTreeFailure;
  /** 操作は完了していて、一覧の取得だけが失敗した */
  isOperationCompleted: boolean;
  onClose: () => void;
  children: ReactNode;
};

function headingOf(failure: FileTreeFailure, isOperationCompleted: boolean): string {
  if (isOperationAlreadyCommitted(failure.error.code)) return "設定に保存できませんでした";
  return isOperationCompleted ? "一覧を取り直せませんでした" : "操作を実行できませんでした";
}

/** ファイルツリーを残したまま、失敗を表示するダイアログ。 */
export default function TreeFailureDialog({
  failure,
  isOperationCompleted,
  onClose,
  children,
}: Props) {
  return (
    <Modal
      label={headingOf(failure, isOperationCompleted)}
      size="sm"
      scroll="content"
      onClose={onClose}
    >
      <div className="file-tree__failure">
        {isOperationCompleted && (
          <p className="file-tree__reloadNote">
            操作は完了しましたが、一覧を取り直せませんでした。
          </p>
        )}
        {children}
      </div>
    </Modal>
  );
}
