import { useState } from "react";
import { useFileTree } from "@/entities/file-tree";
import type { ErrorBoundaryView } from "@/shared/ui/AppErrorBoundary";
import { ErrorFallbackAction, RETRY_LABEL } from "@/shared/ui/error-fallback/ErrorFallbackBody";
import { FloatingErrorFallback } from "@/shared/ui/error-fallback/FloatingErrorFallback";

const CONFLICT = {
  dropLabel: "待っている操作を取り消す",
  dropped: "待っていた操作を取り消しました。もう一度やり直してください。",
};
const KIFU_ERROR = {
  dropLabel: "知らせを閉じる",
  dropped: "知らせを閉じました。",
};

/** モーダルの表示に失敗した場合の表示。原因になる可能性がある通知を、取り消す操作を含む。 */
export function ModalLayerErrorFallback(view: ErrorBoundaryView) {
  const { conflict, kifuError, closeConflict, clearKifuError } = useFileTree();
  const [dropped, setDropped] = useState<string | null>(null);

  const hasStandingNotice = conflict !== null || kifuError !== null;
  const words = conflict !== null ? CONFLICT : KIFU_ERROR;
  const hint = hasStandingNotice
    ? `出しかけの知らせが原因のことがあります。「${words.dropLabel}」を押してから「${RETRY_LABEL}」を押してください。`
    : `別の操作からやり直してから「${RETRY_LABEL}」を押してください。`;

  const handleDrop = () => {
    setDropped(words.dropped);
    closeConflict();
    clearKifuError();
  };

  return (
    <FloatingErrorFallback
      {...view}
      hint={hint}
      extraActions={
        hasStandingNotice && (
          <ErrorFallbackAction secondary onClick={handleDrop}>
            {words.dropLabel}
          </ErrorFallbackAction>
        )
      }
      afterAction={dropped && <p className="error-fallback__hint">{dropped}</p>}
    />
  );
}
