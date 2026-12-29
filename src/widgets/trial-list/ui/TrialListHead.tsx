import { Move } from "lucide-react";
import { useGame } from "@/entities/game";
import { useCommandKey, withKey } from "@/entities/keybinding";
import { PassTurnButton, RearrangeButton } from "@/features/trial-board";
import Button from "@/shared/ui/Button/Button";

/** 検討盤の操作のボタンと、局面を編集している間の案内。 */
export default function TrialListHead({ rearranging }: { rearranging: boolean }) {
  const { exitTrial } = useGame();
  const exitKey = useCommandKey("trial.exit");

  return (
    <>
      <div className="trial-list__head">
        <span className="trial-list__title">検討盤</span>
        <div className="trial-list__actions">
          <PassTurnButton />
          <RearrangeButton />
          <Button
            size="sm"
            motion={false}
            onClick={exitTrial}
            title={withKey("棋譜盤に戻る", exitKey)}
          >
            棋譜盤に戻る
          </Button>
        </div>
      </div>
      {rearranging && (
        <div className="trial-list__mode" role="status">
          <Move size={14} aria-hidden="true" />
          <span className="trial-list__mode-name">局面編集中</span>
          <span className="trial-list__mode-hint">Esc で終える</span>
        </div>
      )}
    </>
  );
}
