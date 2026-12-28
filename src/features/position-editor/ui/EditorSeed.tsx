import { HANDICAP_PRESETS, type HandicapPreset } from "@/entities/kifu/model/handicap";
import Button from "@/shared/ui/Button/Button";
import Select from "@/shared/ui/Form/Select";

type EditorSeedProps = {
  handicap: HandicapPreset | null;
  onPickHandicap: (preset: HandicapPreset) => void;
  onOpenStudyPositions: () => void;
};

function EditorSeed({ handicap, onPickHandicap, onOpenStudyPositions }: EditorSeedProps) {
  return (
    <div className="pos-editor__seed">
      <div className="pos-editor__seed-select">
        <Select
          label="種"
          id="pos-editor-handicap"
          options={HANDICAP_PRESETS}
          value={handicap ?? ""}
          placeholder="手合割から…"
          onChange={onPickHandicap}
        />
      </div>

      <Button onClick={onOpenStudyPositions}>課題局面から…</Button>
    </div>
  );
}

export default EditorSeed;
