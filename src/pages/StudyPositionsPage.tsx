import { usePositionHitNavigation } from "@/features/position-search/model/usePositionHitNavigation";
import PositionKifuList from "@/features/position-search/ui/PositionKifuList";
import StudyPositionsManagerModal from "@/features/study-positions-manager/ui/StudyPositionsManagerModal";
import { useURLParams } from "@/shared/lib/router/useURLParams";

/** 課題局面の画面に、局面がある棋譜の一覧を組み合わせる。棋譜を読み込むまで移動の要求を保持するので、常にマウントする。 */
export default function StudyPositionsPage() {
  const { startNavigationToHit } = usePositionHitNavigation();
  const { closeModal } = useURLParams();

  return (
    <StudyPositionsManagerModal
      renderKifuList={(slot) => (
        <PositionKifuList
          key={slot.sfen}
          {...slot}
          startNavigationToHit={startNavigationToHit}
          onOpened={() => closeModal()}
        />
      )}
    />
  );
}
