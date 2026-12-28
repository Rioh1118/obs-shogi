import Button from "@/shared/ui/Button/Button";
import Modal from "@/shared/ui/Modal";
import "@/shared/ui/ConfirmDialog.scss";

type ConfirmDialogProps = {
  title: string;
  subtitle?: string;
  error?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  isLoading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * 取り消せない操作を実行する前の、確認のダイアログ。
 *
 * `isLoading` が真の間も閉じることができて、実行中の操作は続行する。`error` がある間は、もう一度実行できない。
 */
export default function ConfirmDialog({
  title,
  subtitle,
  error,
  confirmLabel = "削除する",
  cancelLabel = "キャンセル",
  isLoading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal onClose={onCancel} label={title} size="sm" scroll="none">
      <div className="confirm-dialog">
        <p className="confirm-dialog__title">{title}</p>
        {subtitle && <p className="confirm-dialog__sub">{subtitle}</p>}
        {isLoading && <p className="confirm-dialog__sub">閉じても、この操作は続きます。</p>}
        <div className="confirm-dialog__error" role="alert">
          {error && (
            <>
              <span className="confirm-dialog__errorHead">実行できませんでした。</span>
              <span className="confirm-dialog__errorCause">{error}</span>
              <span className="confirm-dialog__errorHint">
                この確認を閉じて、もう一度選択し直してください。
                ファイルが書き込めるかも確認してください。
              </span>
            </>
          )}
        </div>
        <div className="confirm-dialog__actions">
          <Button onClick={onCancel}>{isLoading ? "閉じる" : cancelLabel}</Button>
          <Button tone="danger" onClick={onConfirm} isLoading={isLoading} disabled={!!error}>
            {isLoading ? "削除中…" : confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
