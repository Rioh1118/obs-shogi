import type { Color } from "@/shared/lib/shogi/values";
import { turnLabel } from "@/shared/lib/turn";
import Button from "@/shared/ui/Button/Button";

type EditorTurnProps = {
  color: Color;
  onToggle: () => void;
};

function EditorTurn({ color, onToggle }: EditorTurnProps) {
  return (
    <div className="pos-editor__turn">
      <span className="pos-editor__turn-label">手番</span>
      <span className="pos-editor__turn-value">{turnLabel(color)}</span>
      <Button size="sm" onClick={onToggle}>
        変更
      </Button>
    </div>
  );
}

export default EditorTurn;
