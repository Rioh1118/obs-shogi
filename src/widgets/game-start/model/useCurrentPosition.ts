import { useMemo } from "react";
import { useGame } from "@/entities/game";
import { startFromCurrent, type StartResult } from "@/widgets/game-start/lib/startPosition";

const NO_KIFU_TEXT = "棋譜を開くと、その局面から始められます。";
const IN_TRIAL_TEXT = "検討盤の局面からは対局を始められません。棋譜盤に戻ってください。";

export type CurrentPosition =
  { usable: false; note: string } | { usable: true; label: string; result: StartResult };

/** 「今の局面」の選択肢を返す。棋譜を開いていない場合と、検討盤の間は使用できない。 */
export function useCurrentPosition(): CurrentPosition {
  const { state, view } = useGame();
  const { jkf, cursor } = state;
  const inTrial = view.trial !== null;

  return useMemo<CurrentPosition>(() => {
    if (jkf === null || cursor === null) return { usable: false, note: NO_KIFU_TEXT };
    if (inTrial) return { usable: false, note: IN_TRIAL_TEXT };
    return {
      usable: true,
      label: `今の局面（${cursor.tesuu === 0 ? "開始局面" : `${cursor.tesuu}手目`}）`,
      result: startFromCurrent(jkf, cursor),
    };
  }, [jkf, cursor, inTrial]);
}
