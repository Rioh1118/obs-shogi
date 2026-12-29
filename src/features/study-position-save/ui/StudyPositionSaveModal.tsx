import { useURLParams } from "@/shared/lib/router/useURLParams";
import StudyPositionSaveDialog from "@/features/study-position-save/ui/StudyPositionSaveDialog";

export default function StudyPositionSaveModal() {
  const { params, closeModal } = useURLParams();

  return (
    params.modal === "study-position-save" && (
      <StudyPositionSaveDialog urlSfen={params.sfen} onClose={() => closeModal()} />
    )
  );
}
