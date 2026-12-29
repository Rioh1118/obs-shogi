import { useMemo, useRef } from "react";

import { useCommandHandlers, useCommandKey, withKey } from "@/entities/keybinding";
import { buildPreviewDataFromSfen } from "@/entities/position/lib/buildPreviewDataFromSfen";
import PositionPreviewPane from "@/entities/position/ui/PositionPreviewPane";
import Button from "@/shared/ui/Button/Button";
import Modal from "@/shared/ui/Modal";
import ModalFoot from "@/shared/ui/ModalFoot";
import ModalHead from "@/shared/ui/ModalHead";

import { useSaveTarget } from "@/features/study-position-save/model/useSaveTarget";
import { useStudyPositionForm } from "@/features/study-position-save/model/useStudyPositionForm";
import DeleteStudyPosition from "@/features/study-position-save/ui/DeleteStudyPosition";
import StudyPositionFields from "@/features/study-position-save/ui/StudyPositionFields";

import "@/features/study-position-save/ui/StudyPositionSaveModal.scss";

type Props = {
  /** 保存する局面。`undefined` の場合は、盤に表示している局面を保存する */
  urlSfen: string | undefined;
  onClose: () => void;
};

export default function StudyPositionSaveDialog({ urlSfen, onClose }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const saveKey = useCommandKey("studyPositionSave.save");

  const target = useSaveTarget(urlSfen);
  const sfen = target?.sfen ?? null;
  const { record, form, change, isBusy, error, save, remove } = useStudyPositionForm(sfen, onClose);

  const previewData = useMemo(() => (sfen ? buildPreviewDataFromSfen(sfen) : null), [sfen]);

  useCommandHandlers(
    "studyPositionSave",
    { "studyPositionSave.save": { run: () => void save() } },
    rootRef,
  );

  const title = record ? "課題局面を編集" : "局面を保存";
  const place = target?.placeInKifu;

  return (
    <Modal
      onClose={onClose}
      label={title}
      variant="workspace"
      size="xl"
      scroll="none"
      closeOnEsc
      closeOnOverlay
      showCloseButton
    >
      <div className="sp-save" ref={rootRef}>
        <ModalHead
          title={title}
          description={record && "この局面はすでに保存されています"}
          closable
        />

        <div className="sp-save__body">
          <aside className="sp-save__left">
            <p className="sp-save__context">
              {place && <span>{`${place.tesuu}手目`}</span>}
              {place?.fileName && <span>{place.fileName}</span>}
            </p>
            <div className="sp-save__preview">
              <PositionPreviewPane previewData={previewData} />
            </div>
          </aside>

          <div className="sp-save__right">
            <StudyPositionFields form={form} onChange={change} disabled={isBusy} />
          </div>
        </div>

        {error && (
          <p className="sp-save__error" role="alert">
            {error}
          </p>
        )}

        <ModalFoot
          start={
            record && (
              <DeleteStudyPosition
                key={record.id}
                record={record}
                isBusy={isBusy}
                onDelete={remove}
              />
            )
          }
        >
          <Button onClick={onClose} disabled={isBusy}>
            {"キャンセル"}
          </Button>
          <Button
            tone="primary"
            onClick={save}
            disabled={!sfen || isBusy}
            title={saveKey ? withKey("保存", saveKey) : undefined}
          >
            {isBusy ? "保存中…" : "保存"}
          </Button>
        </ModalFoot>
      </div>
    </Modal>
  );
}
