import { useURLParams } from "@/shared/lib/router/useURLParams";
import OpenedStudyPositionSave from "@/features/study-position-save/ui/OpenedStudyPositionSave";

export default function StudyPositionSavePanel() {
  const { params, closeModal } = useURLParams();

  return (
    params.modal === "study-position-save" && (
      <OpenedStudyPositionSave onClose={() => closeModal()} />
    )
  );
}
