import { useLayoutEffect, useRef } from "react";
import { useCommandHandlers, useCommandKey, withKey } from "@/entities/keybinding";
import {
  useStudyPositionForm,
  type StudyPositionChange,
} from "@/entities/study-positions/model/useStudyPositionForm";
import StudyPositionFields from "@/entities/study-positions/ui/StudyPositionFields";
import { useSaveTarget } from "@/features/study-position-save/model/useSaveTarget";
import DeleteStudyPosition from "@/features/study-position-save/ui/DeleteStudyPosition";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import Button from "@/shared/ui/Button/Button";
import { SidePanel } from "@/shared/ui/side-panel/SidePanel";
import "@/features/study-position-save/ui/StudyPositionSave.scss";

const DONE_TITLES: Record<StudyPositionChange, string> = {
  saved: "課題局面を保存しました",
  deleted: "課題局面を削除しました",
};

type Props = {
  onClose: () => void;
};

export default function OpenedStudyPositionSave({ onClose }: Props) {
  const panelRef = useRef<HTMLElement>(null);
  const saveKey = useCommandKey("studyPositionSave.save");
  const { notify } = useNotify();

  const finish = (change: StudyPositionChange) => {
    onClose();
    notify({
      tier: "info",
      presentation: "toast",
      autoDismiss: true,
      title: DONE_TITLES[change],
    });
  };

  const target = useSaveTarget();
  const sfen = target?.sfen ?? null;
  const { record, form, change, isBusy, isSaving, error, save, remove } = useStudyPositionForm(
    sfen,
    finish,
  );

  useCommandHandlers(
    "studyPositionSave",
    { "studyPositionSave.save": { run: () => void save() } },
    panelRef,
  );

  useLayoutEffect(() => {
    panelRef.current?.querySelector("input")?.focus({ preventScroll: true });
  }, []);

  const closeUnlessBusy = () => {
    if (!isBusy) onClose();
  };

  return (
    <SidePanel
      title={record ? "課題局面を編集" : "局面を保存"}
      holdsWorkspace
      footStart={
        record &&
        !isSaving && (
          <DeleteStudyPosition key={record.id} record={record} isBusy={isBusy} onDelete={remove} />
        )
      }
      actions={
        <>
          <Button onClick={onClose} disabled={isBusy}>
            キャンセル
          </Button>
          <Button
            tone="primary"
            onClick={save}
            disabled={!sfen || isBusy}
            title={saveKey ? withKey("保存", saveKey) : undefined}
          >
            {isSaving ? "保存しています" : "保存"}
          </Button>
        </>
      }
      onClose={closeUnlessBusy}
      panelRef={panelRef}
    >
      <div className="sp-save">
        {(target?.placeInKifu || record) && (
          <div className="sp-save__context">
            {target?.placeInKifu && <p>{target.placeInKifu}</p>}
            {record && <p>この局面は保存済みです。保存すると上書きします。</p>}
          </div>
        )}
        <StudyPositionFields form={form} onChange={change} error={error} disabled={isBusy} />
      </div>
    </SidePanel>
  );
}
