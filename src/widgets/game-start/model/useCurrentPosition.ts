import { useMemo } from "react";
import { useGame } from "@/entities/game";
import { getBaseName } from "@/shared/lib/path";
import {
  currentPositionText,
  startFromCurrent,
  type StartResult,
} from "@/widgets/game-start/lib/startPosition";

const NO_KIFU_TEXT = "今の局面から始めるには、棋譜を開いてください";
const IN_TRIAL_TEXT = "検討盤の局面からは対局を始められません。棋譜盤に戻ってください。";

type CurrentPosition =
  | { usable: false; note: string }
  | {
      usable: true;
      /** 局面の説明の文。局面を作成できない場合は `null` である。 */
      note: string | null;
      result: StartResult;
    };

/** 「今の局面」の選択肢を返す。棋譜を開いていない場合と、検討盤の間は使用できない。 */
export function useCurrentPosition(): CurrentPosition {
  const { state, view } = useGame();
  const { jkf, cursor, loadedAbsPath } = state;
  const inTrial = view.trial !== null;

  return useMemo<CurrentPosition>(() => {
    if (jkf === null || cursor === null) return { usable: false, note: NO_KIFU_TEXT };
    if (inTrial) return { usable: false, note: IN_TRIAL_TEXT };
    const fileName = loadedAbsPath ? getBaseName(loadedAbsPath) : "開いている棋譜";
    return {
      usable: true,
      note: currentPositionText(jkf, cursor, fileName),
      result: startFromCurrent(jkf, cursor),
    };
  }, [jkf, cursor, loadedAbsPath, inTrial]);
}
