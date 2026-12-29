import { useEffect, useMemo, useRef, type KeyboardEvent } from "react";
import { buildPreviewDataFromSfen } from "@/entities/position/lib/buildPreviewDataFromSfen";
import PositionPreviewPane from "@/entities/position/ui/PositionPreviewPane";
import {
  STUDY_POSITION_STATES,
  type StudyPosition,
  type StudyPositionState,
} from "@/entities/study-positions/model/types";
import { isUnmodified } from "@/shared/lib/keyEvent";
import Button from "@/shared/ui/Button/Button";
import Select from "@/shared/ui/Form/Select";
import ModalFoot from "@/shared/ui/ModalFoot";
import { useStudyPicker } from "@/features/position-editor/model/useStudyPicker";
import StudyPickRows from "@/features/position-editor/ui/StudyPickRows";

type EditorStudyPickerProps = {
  positions: StudyPosition[];
  onPick: (position: StudyPosition) => void;
  onBack: () => void;
};

const STATE_OPTIONS: readonly { value: StudyPositionState | ""; label: string }[] = [
  { value: "", label: "全ての状態" },
  ...STUDY_POSITION_STATES,
];

function EditorStudyPicker({ positions, onPick, onBack }: EditorStudyPickerProps) {
  const picker = useStudyPicker(positions);
  const { selected } = picker;

  const selectedSfen = selected?.position.sfen;
  const preview = useMemo(
    () => (selectedSfen === undefined ? null : buildPreviewDataFromSfen(selectedSfen)),
    [selectedSfen],
  );

  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    rootRef.current?.focus();
  }, []);

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (!isUnmodified(e)) return;

    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      picker.step(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter" && selected && !selected.isBroken) {
      e.preventDefault();
      onPick(selected.position);
    }
  };

  return (
    <div className="pos-editor__picker" tabIndex={-1} ref={rootRef} onKeyDown={handleKeyDown}>
      <div className="pos-editor__picker-list">
        <div className="pos-editor__picker-filters">
          <input
            className="form__input pos-editor__picker-search"
            value={picker.query}
            placeholder="ラベル・メモ・タグを検索"
            aria-label="課題局面を検索"
            onChange={(e) => picker.setQuery(e.target.value)}
          />
          <Select
            label="状態"
            id="pos-editor-study-state"
            options={STATE_OPTIONS}
            value={picker.stateFilter}
            onChange={picker.setStateFilter}
          />
        </div>

        <StudyPickRows
          choices={picker.choices}
          selected={selected}
          emptyText={
            positions.length === 0
              ? "課題局面がまだありません。"
              : "この条件に合う課題局面はありません。"
          }
          onSelect={picker.select}
          onPick={onPick}
        />
      </div>

      <div className="pos-editor__picker-detail">
        {selected?.isBroken ? (
          <p className="pos-editor__picker-empty">
            この課題局面は盤に載せられません。保存されている局面の綴りが壊れています。
          </p>
        ) : (
          <PositionPreviewPane previewData={preview} />
        )}
      </div>

      <ModalFoot>
        <Button onClick={onBack}>戻る</Button>
      </ModalFoot>
    </div>
  );
}

export default EditorStudyPicker;
