import { Play, Square } from "lucide-react";
import type { EngineStatus } from "@/entities/analysis";
import { useCommandKey, withKey } from "@/entities/keybinding";
import Button from "@/shared/ui/Button/Button";
import { canToggleAnalysis, engineStepOf } from "@/widgets/analysis-pane/lib/engineStep";

type Props = {
  status: EngineStatus;
  isAnalyzing: boolean;
  stopping: boolean;
  canStart: boolean;
  retry: boolean;
  slowStart: boolean;
  onToggle: () => void;
  onRestart: () => void;
  onOpenSettings: () => void;
  onCancelStart: () => void;
};

function TextAction({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button size="sm" motion={false} onClick={onClick}>
      {label}
    </Button>
  );
}

export function EngineAction({
  status,
  isAnalyzing,
  stopping,
  canStart,
  retry,
  slowStart,
  onToggle,
  onRestart,
  onOpenSettings,
  onCancelStart,
}: Props) {
  const toggleKey = useCommandKey("analysis.toggle");
  switch (engineStepOf(status, slowStart)) {
    case "restart":
      return <TextAction label="再起動" onClick={onRestart} />;
    case "recover":
      return retry ? (
        <TextAction label="もう一度起動" onClick={onRestart} />
      ) : (
        <TextAction label="設定を開く" onClick={onOpenSettings} />
      );
    case "cancel-start":
      return <TextAction label="起動を中止" onClick={onCancelStart} />;
    case "toggle":
      break;
  }

  const toggleLabel = isAnalyzing ? "検討を中断" : "検討を開始";
  return (
    <button
      className="analysis-controls__iconBtn"
      onClick={onToggle}
      disabled={!canToggleAnalysis({ status, isAnalyzing, stopping, canStart })}
      title={withKey(toggleLabel, toggleKey)}
      aria-label={toggleLabel}
    >
      {isAnalyzing ? (
        <Square className="analysis-controls__icon" />
      ) : (
        <Play className="analysis-controls__icon" />
      )}
    </button>
  );
}
