import { Bookmark } from "lucide-react";
import { HANDICAP_PRESETS, type HandicapPreset } from "@/entities/kifu/model/handicap";
import { Color } from "@/shared/lib/shogi/values";
import Segment from "@/shared/ui/Form/Segment";
import Select from "@/shared/ui/Form/Select";

const TURNS = [
  { value: "black", label: "先手番", color: Color.Black },
  { value: "white", label: "後手番", color: Color.White },
] as const;

type EditorSeedProps = {
  /** 盤の局面と一致する手合割。一致する手合割がない場合は `null` */
  handicap: HandicapPreset | null;
  /** `handicap` が `null` の場合に表示する、開始局面の名前 */
  positionName: string;
  turn: Color;
  onPickHandicap: (preset: HandicapPreset) => void;
  onOpenStudyPositions: () => void;
  onChangeTurn: (turn: Color) => void;
};

/** 盤の上に表示する、開始局面と手番の選択 */
function EditorSeed({
  handicap,
  positionName,
  turn,
  onPickHandicap,
  onOpenStudyPositions,
  onChangeTurn,
}: EditorSeedProps) {
  const handleTurn = (value: (typeof TURNS)[number]["value"]) => {
    const next = TURNS.find((option) => option.value === value);
    if (next) onChangeTurn(next.color);
  };

  return (
    <div className="pos-editor__seed">
      <Select
        label="開始局面"
        id="pos-editor-handicap"
        options={HANDICAP_PRESETS}
        value={handicap ?? ""}
        placeholder={positionName}
        onChange={onPickHandicap}
      />

      <button type="button" className="pos-editor__study-button" onClick={onOpenStudyPositions}>
        <Bookmark size={16} aria-hidden="true" />
        課題局面から選択
      </button>
      <span className="pos-editor__seed-divider" aria-hidden="true" />

      <Segment
        label="手番"
        hidesLabel
        options={TURNS}
        value={turn === Color.Black ? "black" : "white"}
        onChange={handleTurn}
      />
    </div>
  );
}

export default EditorSeed;
