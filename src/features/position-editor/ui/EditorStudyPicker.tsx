import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { buildPreviewDataFromSfen } from "@/entities/position/lib/buildPreviewDataFromSfen";
import { stateFromSfen } from "@/entities/position/lib/positionDraft";
import PositionPreviewPane from "@/entities/position/ui/PositionPreviewPane";
import {
  STUDY_POSITION_STATES,
  studyPositionStateLabel,
  type StudyPosition,
  type StudyPositionState,
} from "@/entities/study-positions/model/types";
import Button from "@/shared/ui/Button/Button";
import Select from "@/shared/ui/Form/Select";
import ModalFoot from "@/shared/ui/ModalFoot";
import { isUnmodified } from "@/shared/lib/keyEvent";

type EditorStudyPickerProps = {
  positions: StudyPosition[];
  onPick: (position: StudyPosition) => void;
  onBack: () => void;
};

const STATE_OPTIONS: readonly { value: StudyPositionState | ""; label: string }[] = [
  { value: "", label: "全ての状態" },
  ...STUDY_POSITION_STATES,
];

const rowId = (position: StudyPosition) => `pos-editor-study-${position.id}`;

function EditorStudyPicker({ positions, onPick, onBack }: EditorStudyPickerProps) {
  const [query, setQuery] = useState("");
  const [stateFilter, setStateFilter] = useState<StudyPositionState | "">("");
  const [lookingId, setLookingId] = useState<string | null>(null);
  const faceRef = useRef<HTMLDivElement>(null);

  const unusable = useMemo(() => {
    const bad = new Set<string>();
    for (const p of positions) if (!stateFromSfen(p.sfen)) bad.add(p.id);
    return bad;
  }, [positions]);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return positions.filter((p) => {
      if (stateFilter !== "" && p.state !== stateFilter) return false;
      if (needle === "") return true;
      return (
        p.label.toLowerCase().includes(needle) ||
        p.description.toLowerCase().includes(needle) ||
        p.tags.some((tag) => tag.toLowerCase().includes(needle))
      );
    });
  }, [positions, query, stateFilter]);

  const looking = shown.find((p) => p.id === lookingId) ?? shown[0] ?? null;
  const lookingIndex = looking ? shown.indexOf(looking) : -1;
  const preview = useMemo(
    () => (looking ? buildPreviewDataFromSfen(looking.sfen) : null),
    [looking],
  );

  // ブラウザは `aria-activedescendant` で指定した要素をスクロールしないので、スクリプトでスクロールする。
  // https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/#kbd_focus_activedescendant
  const lookingRowId = looking ? rowId(looking) : undefined;
  useEffect(() => {
    if (!lookingRowId) return;
    document.getElementById(lookingRowId)?.scrollIntoView({ block: "nearest" });
  }, [lookingRowId]);

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (!isUnmodified(e)) return;

    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      const next = Math.max(0, Math.min(shown.length - 1, lookingIndex + step));
      setLookingId(shown[next]?.id ?? null);
      return;
    }

    if (e.key === "Enter" && looking && !unusable.has(looking.id)) {
      e.preventDefault();
      onPick(looking);
    }
  };

  useEffect(() => {
    faceRef.current?.focus();
  }, []);

  return (
    <div className="pos-editor__picker" tabIndex={-1} ref={faceRef} onKeyDown={handleKeyDown}>
      <div className="pos-editor__picker-list">
        <div className="pos-editor__picker-filters">
          <input
            className="form__input pos-editor__picker-search"
            value={query}
            placeholder="ラベル・メモ・タグを検索"
            aria-label="課題局面を検索"
            onChange={(e) => setQuery(e.target.value)}
          />
          <Select
            label="状態"
            id="pos-editor-study-state"
            options={STATE_OPTIONS}
            value={stateFilter}
            onChange={setStateFilter}
          />
        </div>

        <div
          className="pos-editor__picker-rows"
          role="listbox"
          aria-label="課題局面"
          aria-activedescendant={lookingRowId}
        >
          {shown.length === 0 ? (
            <p className="pos-editor__picker-empty">
              {positions.length === 0
                ? "課題局面がまだありません。"
                : "この条件に合う課題局面はありません。"}
            </p>
          ) : (
            shown.map((position, index) => {
              const broken = unusable.has(position.id);
              return (
                <div
                  key={position.id}
                  id={rowId(position)}
                  className={[
                    "pos-editor__picker-row",
                    index === lookingIndex && "is-looking",
                    broken && "is-broken",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  role="option"
                  aria-selected={index === lookingIndex}
                  aria-disabled={broken}
                  title={
                    broken ? "保存されている局面の綴りが壊れていて、盤に載せられません" : undefined
                  }
                  onClick={
                    broken
                      ? undefined
                      : (e) =>
                          e.detail >= 2 && index === lookingIndex
                            ? onPick(position)
                            : setLookingId(position.id)
                  }
                >
                  <span className="pos-editor__picker-label">
                    {position.label || "（タイトルなし）"}
                  </span>
                  <span className="pos-editor__picker-state">
                    {broken ? "読めません" : studyPositionStateLabel(position.state)}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="pos-editor__picker-detail">
        {looking && unusable.has(looking.id) ? (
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
