import { closeConfirmText } from "@/features/app-window/lib/closeConfirmText";
import { useCloseGuard } from "@/features/app-window/model/useCloseGuard";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";

/**
 * ウィンドウを閉じる要求を受信して、必要な場合に、閉じるかどうかを確認する。
 *
 * アプリに1つだけ配置する。作業画面のレンダリングが失敗した場合も動作するように、`RuntimeShell` の外に配置する。
 */
export function CloseGuard() {
  const { confirmation, closeAnyway, cancel } = useCloseGuard();
  if (!confirmation) return null;

  const { title, subtitle } = closeConfirmText(confirmation);
  return (
    <ConfirmDialog
      title={title}
      subtitle={subtitle}
      confirmLabel="閉じる"
      cancelLabel="閉じない"
      onConfirm={closeAnyway}
      onCancel={cancel}
    />
  );
}
