import { useCallback } from "react";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { usePositionHitNavigation } from "@/features/position-search/model/usePositionHitNavigation";
import OpenedPositionSearch from "@/features/position-search/ui/OpenedPositionSearch";

export default function PositionSearchPanel() {
  const { params, closeModal } = useURLParams();
  const { startNavigationToHit } = usePositionHitNavigation();

  const close = useCallback(() => closeModal(), [closeModal]);
  const closeWithoutReturn = useCallback(() => closeModal({ skipReturn: true }), [closeModal]);

  return (
    params.modal === "position-search" && (
      <OpenedPositionSearch
        key={params.sfen}
        urlSfen={params.sfen}
        startNavigationToHit={startNavigationToHit}
        onClose={close}
        onOpened={closeWithoutReturn}
      />
    )
  );
}
