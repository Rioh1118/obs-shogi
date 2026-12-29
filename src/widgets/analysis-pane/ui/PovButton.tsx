import { RotateCw } from "lucide-react";
import { useCommandKey, withKey } from "@/entities/keybinding";
import { useBoardOrientation } from "@/features/board-orientation";
import { AnalysisIconButton } from "@/widgets/analysis-pane/ui/AnalysisIconButton";

export function PovButton() {
  const { isGotePov, toggle } = useBoardOrientation();
  const povKey = useCommandKey("board.togglePov");
  const label = isGotePov ? "先手視点に戻す" : "後手視点にする";

  return (
    <AnalysisIconButton
      icon={RotateCw}
      label={label}
      title={withKey(label, povKey)}
      pressed={isGotePov}
      onClick={toggle}
    />
  );
}
