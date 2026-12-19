import { ArrowLeftRight } from "lucide-react";
import { useCommandKey, withKey } from "@/entities/keybinding";
import Button from "@/shared/ui/Button/Button";
import { PASS_TURN_IN_CHECK_TEXT } from "@/features/trial-board/lib/refusals";
import { usePassTurn } from "@/features/trial-board/model/usePassTurn";

const ICON_SIZE = 16;

/**
 * 「手番を渡す」の記号のボタン。検討盤の一覧の見出しに、「棋譜盤に戻る」と並べて置く。
 * 押せないときは、説明が理由になる。
 */
function PassTurnButton() {
  const { run, refusal } = usePassTurn();
  const key = useCommandKey("trial.passTurn");
  const title = refusal === "inCheck" ? PASS_TURN_IN_CHECK_TEXT : withKey("手番を渡す", key);

  return (
    <Button
      size="sm"
      motion={false}
      onClick={run}
      disabled={refusal !== null}
      title={title}
      aria-label="手番を渡す"
    >
      <ArrowLeftRight size={ICON_SIZE} aria-hidden="true" />
    </Button>
  );
}

export default PassTurnButton;
