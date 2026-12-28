import { Move } from "lucide-react";
import { useGame } from "@/entities/game";
import { useCommandKey, withKey } from "@/entities/keybinding";
import Button from "@/shared/ui/Button/Button";

const ICON_SIZE = 16;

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
