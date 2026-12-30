import { PositionTools } from "@/widgets/analysis-pane/ui/PositionTools";
import { PovButton } from "@/widgets/analysis-pane/ui/PovButton";
import "@/widgets/analysis-pane/ui/AnalysisControls.scss";

/** 盤の向きと、盤の局面を使用する操作。 */
export function BoardTools() {
  return (
    <div className="analysis-controls__group" role="group" aria-label="盤の局面">
      <PovButton />
      <PositionTools />
    </div>
  );
}
