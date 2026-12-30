import type { ReactNode } from "react";
import StudyPositionsManager, {
  type KifuListSlot,
} from "@/features/study-positions-manager/ui/StudyPositionsManager";
import { useURLParams } from "@/shared/lib/router/useURLParams";

type Props = {
  renderKifuList: (slot: KifuListSlot) => ReactNode;
};

/** 課題局面の画面。タイトルバーを除く全体に表示する。 */
export default function StudyPositionsManagerModal({ renderKifuList }: Props) {
  const { params } = useURLParams();
  const isOpen = params.modal === "study-positions";
  const isReturnTarget = params.returnTo === "study-positions";

  return (
    (isOpen || isReturnTarget) && (
      <StudyPositionsManager isOpen={isOpen} renderKifuList={renderKifuList} />
    )
  );
}
