import { useURLParams } from "@/shared/lib/router/useURLParams";
import StudyPositionsManager from "@/features/study-positions-manager/ui/StudyPositionsManager";

export default function StudyPositionsManagerModal() {
  const { params } = useURLParams();
  const isOpen = params.modal === "study-positions";
  const isReturnTarget = params.returnTo === "study-positions";

  // 一覧から開いたモーダルを閉じると、この一覧に戻る。それまで、絞り込みと選択を残す。
  return (isOpen || isReturnTarget) && <StudyPositionsManager isOpen={isOpen} />;
}
