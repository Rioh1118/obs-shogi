import Modal from "@/shared/ui/Modal";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import { useSettingsLeave } from "@/features/settings/model/settingsLeave";
import { SettingsLeaveProvider } from "@/features/settings/ui/SettingsLeaveProvider";
import SettingsPanel from "@/features/settings/ui/SettingsPanel";

function SettingsPage() {
  const { closeModal } = useURLParams();
  const leave = useSettingsLeave();
  const close = () => leave(() => closeModal());

  return (
    <Modal onClose={close} label="設定" variant="page">
      <SettingsPanel onClose={close} />
    </Modal>
  );
}

/** 設定の画面。タイトルバーを除く全体に表示する。 */
export default function SettingsModal() {
  const { params } = useURLParams();
  if (params.modal !== "settings") return null;

  return (
    <SettingsLeaveProvider>
      <SettingsPage />
    </SettingsLeaveProvider>
  );
}
