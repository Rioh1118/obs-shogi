import { useGame } from "@/entities/game";
import { useCommandKey, withKey } from "@/entities/keybinding";
import ControlButton from "@/shared/ui/ControlButton";
import "@/features/trial-board/ui/TrialToggleButton.scss";
import { TRIAL_ENTRY_REFUSAL_TEXT } from "@/features/trial-board/lib/refusals";
import { useEnterTrial } from "@/features/trial-board/model/useEnterTrial";

/**
 * 手の移動の帯の右端の「検討盤」。棋譜盤なら検討盤に入り、検討盤なら棋譜盤に戻る。
 * 検討盤にいる間は押した見た目になる（`docs/spec/features/trial-board.md` の「入口」）。
 */
function TrialToggleButton() {
  const { view, exitTrial } = useGame();
  const enter = useEnterTrial();
  const enterKey = useCommandKey("trial.enter");
  const exitKey = useCommandKey("trial.exit");
  const inTrial = view.trial !== null;

  if (inTrial) {
    return (
      <ControlButton
        onClick={exitTrial}
        pressed
        className="trial-toggle"
        title={withKey("棋譜盤に戻る", exitKey)}
      >
        検討盤
      </ControlButton>
    );
  }
  return (
    <ControlButton
      onClick={enter.run}
      pressed={false}
      disabled={enter.refusal !== null}
      className="trial-toggle"
      title={
        enter.refusal === "inGame"
          ? TRIAL_ENTRY_REFUSAL_TEXT.inGame
          : withKey("検討盤に入る", enterKey)
      }
    >
      検討盤
    </ControlButton>
  );
}

export default TrialToggleButton;
