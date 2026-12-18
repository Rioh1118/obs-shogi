import { ArrowLeftRight } from "lucide-react";
import { useCommandKey, withKey } from "@/entities/keybinding";
import { PASS_TURN_REFUSAL_TEXT } from "../lib/passTurnRefusal";
import { usePassTurn } from "../model/usePassTurn";

/**
 * 「手番を渡す」の記号のボタン。検討盤にいなければ入る。
 *
 * 見た目は並びの親（ドックの右端の「局面の道具」）の部品に揃えるので、クラスは受け取る。
 * 押せないときは、説明が理由になる。
 */
function PassTurnButton({
  className,
  iconClassName,
}: {
  className: string;
  iconClassName: string;
}) {
  const { run, refusal } = usePassTurn();
  const key = useCommandKey("trial.passTurn");
  const title =
    refusal === null || refusal === "noPosition"
      ? withKey("手番を渡す", key)
      : PASS_TURN_REFUSAL_TEXT[refusal];

  return (
    <button className={className} onClick={run} disabled={refusal !== null} title={title}>
      <ArrowLeftRight className={iconClassName} />
    </button>
  );
}

export default PassTurnButton;
