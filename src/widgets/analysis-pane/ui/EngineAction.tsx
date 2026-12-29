import { Play, Square } from "lucide-react";
import type { EngineStatus } from "@/entities/analysis";
import { useCommandKey, withKey } from "@/entities/keybinding";
import Button from "@/shared/ui/Button/Button";
import { canToggleAnalysis, engineStepOf } from "@/widgets/analysis-pane/lib/engineStep";
import { AnalysisIconButton } from "@/widgets/analysis-pane/ui/AnalysisIconButton";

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

/** エンジンの状態に応じて、利用者が次に実行する操作のボタン。 */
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
    case "toggle": {
      const label = isAnalyzing ? "検討を中断" : "検討を開始";
      return (
        <AnalysisIconButton
          icon={isAnalyzing ? Square : Play}
          label={label}
          title={withKey(label, toggleKey)}
          disabled={!canToggleAnalysis({ status, isAnalyzing, stopping, canStart })}
          onClick={onToggle}
        />
      );
    }
  }
}
