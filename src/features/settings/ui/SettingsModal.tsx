import Modal from "@/shared/ui/Modal";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import SettingsPanel from "@/features/settings/ui/SettingsPanel";

export default function SettingsModal() {
  const { params, closeModal } = useURLParams();
  const isOpen = params.modal === "settings";

  if (!isOpen) return null;

  return (
    <Modal
      onClose={closeModal}
      label="設定"
      size="xl"
      variant="workspace"
      scroll="none"
      showCloseButton
    >
      <SettingsPanel />
    </Modal>
  );
}
