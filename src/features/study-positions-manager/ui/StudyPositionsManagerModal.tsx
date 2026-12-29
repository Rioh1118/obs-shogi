import { useURLParams } from "@/shared/lib/router/useURLParams";
import StudyPositionsManager from "@/features/study-positions-manager/ui/StudyPositionsManager";

export default function StudyPositionsManagerModal() {
  const { params } = useURLParams();
  const isOpen = params.modal === "study-positions";
  const isReturnTarget = params.returnTo === "study-positions";

  return (isOpen || isReturnTarget) && <StudyPositionsManager isOpen={isOpen} />;
}
