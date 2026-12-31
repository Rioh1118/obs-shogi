import { useEffect, useRef } from "react";
import { useCommandHandlers, useCommandKey, withKey } from "@/entities/keybinding";
import type { StudyPosition } from "@/entities/study-positions/model/types";
import { useStudyPositionForm } from "@/entities/study-positions/model/useStudyPositionForm";
import StudyPositionFields from "@/entities/study-positions/ui/StudyPositionFields";
import Button from "@/shared/ui/Button/Button";

export type EditProgress = "unchanged" | "changed" | "saving";

type Props = {
  position: StudyPosition;
  onProgress: (progress: EditProgress) => void;
  /** 保存に成功した場合と、取り消した場合に呼び出す */
  onClose: () => void;
};

/** 詳細の中の、課題局面の編集。 */
export function PositionEdit({ position, onProgress, onClose }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const saveKey = useCommandKey("studyPositionSave.save");
  const { form, change, isChanged, isBusy, error, save } = useStudyPositionForm(
    position.sfen,
    onClose,
    position.id,
  );
  const progress = isBusy ? "saving" : isChanged ? "changed" : "unchanged";

  useEffect(() => onProgress(progress), [onProgress, progress]);

  useCommandHandlers(
    "studyPositionSave",
    { "studyPositionSave.save": { run: () => void save() } },
    rootRef,
  );

  useEffect(() => {
    rootRef.current?.querySelector("input")?.focus();
  }, []);

  return (
    <div className="sp-detail__edit" ref={rootRef}>
      <StudyPositionFields form={form} onChange={change} error={error} disabled={isBusy} />
      <div className="sp-detail__editActions">
        <Button onClick={onClose} disabled={isBusy}>
          キャンセル
        </Button>
        <Button
          tone="primary"
          onClick={save}
          disabled={isBusy}
          title={saveKey ? withKey("保存", saveKey) : undefined}
        >
          {isBusy ? "保存しています" : "保存"}
        </Button>
      </div>
    </div>
  );
}
