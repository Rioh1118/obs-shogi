import { useRef } from "react";

import { useFileTree } from "@/entities/file-tree";
import { useGame } from "@/entities/game";
import { useCommandHandlers, useCommandKey, withKey } from "@/entities/keybinding";
import type { KifuHeaderForm } from "@/entities/kifu/lib/kifuHeaderFields";
import { getBaseName } from "@/shared/lib/path";
import { useScrollMore } from "@/shared/lib/useScrollMore";
import { useUnsavedInput } from "@/shared/lib/pendingWork";
import Button from "@/shared/ui/Button/Button";
import Modal from "@/shared/ui/Modal";
import ModalFoot from "@/shared/ui/ModalFoot";
import ModalHead from "@/shared/ui/ModalHead";

import { headerInputId } from "@/features/edit-kifu-header/lib/headerInputId";
import { useKifuHeaderForm } from "@/features/edit-kifu-header/model/useKifuHeaderForm";
import { useSaveKifuHeader } from "@/features/edit-kifu-header/model/useSaveKifuHeader";
import KifuHeaderFields from "@/features/edit-kifu-header/ui/KifuHeaderFields";
import OtherHeaderFields from "@/features/edit-kifu-header/ui/OtherHeaderFields";
import "@/features/edit-kifu-header/ui/KifuHeaderModal.scss";

const TITLE = "棋譜の情報";
const CSA_NOTICE = "CSA の棋譜には、省略名、表題、タグを保存できません。";

type Props = {
  /** モーダルを開いた時点の棋譜の情報 */
  opened: KifuHeaderForm;
  closeModal: () => void;
};

export default function KifuHeaderDialog({ opened, closeModal }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useScrollMore<HTMLDivElement>();
  const { loadedAbsPath } = useGame().state;
  const savesAsCsa = useFileTree().kifuFormat === "csa";
  const saveKey = useCommandKey("kifuHeader.save");

  const form = useKifuHeaderForm(opened, savesAsCsa);
  const { isSaving, failure, clearFailure, save } = useSaveKifuHeader(closeModal);
  useUnsavedInput(form.isChanged ? "棋譜の情報" : null);

  const submit = async () => {
    if (isSaving) return;
    clearFailure();
    const result = form.submit();
    if (result.status === "refused") {
      rootRef.current?.querySelector<HTMLInputElement>(`#${headerInputId(result.first)}`)?.focus();
    } else if (Object.keys(result.changes).length === 0) {
      closeModal();
    } else {
      await save(result.changes);
    }
  };

  useCommandHandlers("kifuHeader", { "kifuHeader.save": { run: () => void submit() } }, rootRef);

  return (
    <Modal
      onClose={closeModal}
      label={TITLE}
      size="md"
      closeOnEsc={!isSaving}
      closeOnOverlay={false}
    >
      <div className="kifu-header" ref={rootRef}>
        <ModalHead title={TITLE} description={loadedAbsPath && getBaseName(loadedAbsPath)} />

        <div className="kifu-header__body" ref={bodyRef}>
          {savesAsCsa && <p className="kifu-header__notice">{CSA_NOTICE}</p>}
          <KifuHeaderFields
            form={form}
            handicap={opened.handicap}
            savesAsCsa={savesAsCsa}
            disabled={isSaving}
          />
          {opened.otherFields.length > 0 && (
            <OtherHeaderFields fields={opened.otherFields} savesAsCsa={savesAsCsa} />
          )}
        </div>

        <ModalFoot
          start={
            failure && (
              <p className="kifu-header__failure" role="alert">
                {failure}
              </p>
            )
          }
        >
          <Button onClick={() => closeModal()} disabled={isSaving}>
            キャンセル
          </Button>
          <Button
            tone="primary"
            onClick={() => void submit()}
            disabled={isSaving}
            title={saveKey ? withKey("保存", saveKey) : undefined}
          >
            {isSaving ? "保存しています" : "保存"}
          </Button>
        </ModalFoot>
      </div>
    </Modal>
  );
}
