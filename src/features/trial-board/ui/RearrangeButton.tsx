import { Move } from "lucide-react";
import { useGame } from "@/entities/game";
import { useCommandKey, withKey } from "@/entities/keybinding";
import Button from "@/shared/ui/Button/Button";

const ICON_SIZE = 16;

/**
 * 「局面を編集」の切り替え。検討盤の一覧の見出しに、「手番を渡す」と並べて置く。
 * 押している間は、検討盤の盤で駒を自由に動かせる（`docs/spec/features/trial-board.md` の「局面を編集」）。
 */
function RearrangeButton() {
  const { view, toggleRearrange } = useGame();
  const key = useCommandKey("trial.rearrange");
  const rearranging = view.trial?.rearranging ?? false;

  return (
    <Button
      size="sm"
      motion={false}
      onClick={toggleRearrange}
      aria-pressed={rearranging}
      title={withKey(rearranging ? "局面の編集を終える" : "局面を編集", key)}
      aria-label="局面を編集"
    >
      <Move size={ICON_SIZE} aria-hidden="true" />
    </Button>
  );
}

export default RearrangeButton;
