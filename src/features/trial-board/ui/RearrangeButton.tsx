import { Move } from "lucide-react";
import { useGame } from "@/entities/game";
import { useCommandKey, withKey } from "@/entities/keybinding";
import Button from "@/shared/ui/Button/Button";

const ICON_SIZE = 16;

/**
 * 「駒を置き直す」の切り替え。検討盤の一覧の見出しに、「手番を渡す」と並べて置く。
 * 押している間は、検討盤の盤で駒を自由に動かせる（`docs/spec/features/trial-board.md` の「駒を置き直す」）。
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
      title={withKey(rearranging ? "駒の置き直しを終える" : "駒を置き直す", key)}
      aria-label="駒を置き直す"
    >
      <Move size={ICON_SIZE} aria-hidden="true" />
    </Button>
  );
}

export default RearrangeButton;
