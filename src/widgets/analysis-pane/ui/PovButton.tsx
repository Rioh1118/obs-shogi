import { ArrowDownUp } from "lucide-react";
import { useCommandKey, withKey } from "@/entities/keybinding";
import { useBoardOrientation } from "@/features/board-orientation";
import { AnalysisButton } from "@/widgets/analysis-pane/ui/AnalysisButton";

export function PovButton() {
  const { isGotePov, toggle } = useBoardOrientation();
  const povKey = useCommandKey("board.togglePov");
  const title = isGotePov ? "先手視点に戻す" : "後手視点にする";

  return (
    <AnalysisButton
      icon={ArrowDownUp}
      label="反転"
      title={withKey(title, povKey)}
      pressed={isGotePov}
      onClick={toggle}
    />
  );
}
