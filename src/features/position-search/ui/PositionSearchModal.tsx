import { useCallback } from "react";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { usePositionHitNavigation } from "@/features/position-search/model/usePositionHitNavigation";
import PositionSearchDialog from "@/features/position-search/ui/PositionSearchDialog";

export default function PositionSearchModal() {
  const { params, closeModal } = useURLParams();
  // 選択したヒットの棋譜は、モーダルを閉じた後に読み込みが完了するので、閉じている間も呼び出す。
  const { startNavigationToHit } = usePositionHitNavigation();

  const close = useCallback(() => closeModal(), [closeModal]);
  const closeWithoutReturn = useCallback(() => closeModal({ skipReturn: true }), [closeModal]);

  return (
    params.modal === "position-search" && (
      <PositionSearchDialog
        urlSfen={params.sfen}
        startNavigationToHit={startNavigationToHit}
        onClose={close}
        onOpened={closeWithoutReturn}
      />
    )
  );
}
