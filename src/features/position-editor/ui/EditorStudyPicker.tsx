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

/**
 * 状態の絞り込み。空文字は「絞らない」
 *
 * `Select` は選択肢の値しか返さないので、`""` もここに並べておけば
 * 呼び出し側側でキャストが要らない
 */
const STATE_OPTIONS: readonly { value: StudyPositionState | ""; label: string }[] = [
  { value: "", label: "全ての状態" },
  ...STUDY_POSITION_STATES,
];

const rowId = (position: StudyPosition) => `pos-editor-study-${position.id}`;

/**
 * 課題局面から種を選ぶパネル
 *
 * **確定ボタンを置かない。行を押した瞬間に載って盤のパネルへ戻る。**
 * 下見（どんな局面か見るだけ）はホバーと ↑↓ が受け持つので、
 * 「選ぶ」と「決める」を2手に割る必要が無い。
 *
 * 一覧が空のときに「登録してください」と書かない —— ここから登録する導線が無いので、
 * 書いても行き止まりになる。何が無いのかだけを言う。
 */
function EditorStudyPicker({ positions, onPick, onBack }: EditorStudyPickerProps) {
  const [query, setQuery] = useState("");
  const [stateFilter, setStateFilter] = useState<StudyPositionState | "">("");
  const [lookingId, setLookingId] = useState<string | null>(null);
  const faceRef = useRef<HTMLDivElement>(null);

  /**
   * 盤に載せられない課題局面
   *
   * `study_positions.json` は Rust 側に SFEN の検査が無いので、読めない綴りが入りうる。
   * **押しても何も起きない行にしない** —— 押す前に沈めて、理由をその場に残す。
   */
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

  // **選んだ行そのもので覚える。** 位置で覚えると、絞り込みで件数が変わらないまま
  // 中身が入れ替わったときに、押していない別の局面へ黙って移る
  const looking = shown.find((p) => p.id === lookingId) ?? shown[0] ?? null;
  const lookingIndex = looking ? shown.indexOf(looking) : -1;
  const preview = useMemo(
    () => (looking ? buildPreviewDataFromSfen(looking.sfen) : null),
    [looking],
  );

  // ↑↓ で移った行を見える所へ流す。`aria-activedescendant` で指す行は、流すのが書き手の役目
  // https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/#kbd_focus_activedescendant
  const lookingRowId = looking ? rowId(looking) : undefined;
  useEffect(() => {
    if (!lookingRowId) return;
    document.getElementById(lookingRowId)?.scrollIntoView({ block: "nearest" });
  }, [lookingRowId]);

  const handleKeyDown = (e: KeyboardEvent) => {
    // 入力欄ではキャレット移動・IME 候補操作を優先する
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (!isUnmodified(e)) return;

    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      const next = Math.max(0, Math.min(shown.length - 1, lookingIndex + step));
      setLookingId(shown[next]?.id ?? null);
      return;
    }

    // **鍵盤で始めたら鍵盤で終われること。** ↑↓ で選ぶだけできて決める操作が無いと、
    // 鍵盤だけの利用者は種を1つも選べない。沈めた行は押下と同じで受け付けない
    if (e.key === "Enter" && looking && !unusable.has(looking.id)) {
      e.preventDefault();
      onPick(looking);
    }
  };

  // パネルに入ったら焦点を移す。**移さないと ↑↓ が効かない** ——
  // 「課題局面から」のボタンはパネルへ入った時点で消えるので、`Modal` が焦点を
  // タブへ引き戻し、`handleKeyDown`は合成イベントの経路から外れる
  useEffect(() => {
    faceRef.current?.focus();
  }, []);

  return (
    <div
      className="pos-editor__picker"
      // 一覧に焦点が無くても ↑↓ で下見できるようにする。モーダルの中でこのパネルだけが出ている
      tabIndex={-1}
      ref={faceRef}
      onKeyDown={handleKeyDown}
    >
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
                  // 1回目で選び、2回目で載せる。局面検索の一覧と同じ規則で、
                  // 「見たいだけ」を押下で表せるようにする。ホバーでは動かさない ——
                  // 通り過ぎただけでプレビューが変わると、見たい局面に辿り着けない。
                  //
                  // `dblclick` を使わないのは、あれが保証するのは2打が同じ**要素**に
                  // 落ちたことだけだから。`detail`（打鍵の連なり）と
                  // 「1打目が選んだ行か」の両方を見れば、2打とも同じ行だったかが決まる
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
