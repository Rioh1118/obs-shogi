import { useEffect, useRef } from "react";
import { useGame } from "@/entities/game";
import { useURLParams, type PovType } from "@/shared/lib/router/useURLParams";

/**
 * 盤の棋譜が別の棋譜に変わった場合に、盤の向きを設定する。
 *
 * 名前の変更、移動、同じ棋譜の読み込み直しでは、向きを変更しない。盤のコンポーネントの外で、1か所だけで使用する。
 *
 * @param startPovFor 棋譜のパスから、設定する向きを返す関数。`"keep"` は現在の向きを保持して、`undefined` は先手を手前にする。
 */
export function useResetOrientationOnKifuChange(
  startPovFor: (path: string | null) => PovType | "keep" | undefined = () => undefined,
) {
  const { state } = useGame();
  const { params, updateParams } = useURLParams();

  const shownKifuPath = state.loadedAbsPath;
  const boardSeq = state.boardSeq;

  const shownKifuRef = useRef<{ path: string | null; seq: number }>({ path: null, seq: 0 });

  useEffect(() => {
    const shown = shownKifuRef.current;
    if (shown.path === shownKifuPath && shown.seq === boardSeq) return;

    const samePath = shown.path === shownKifuPath;

    const renamed = shown.seq === boardSeq;

    shownKifuRef.current = { path: shownKifuPath, seq: boardSeq };
    if (samePath || renamed) return;

    const pov = startPovFor(shownKifuPath);
    if (pov === "keep" || params.pov === pov) return;

    updateParams({ pov }, { replace: true });
  }, [shownKifuPath, boardSeq, params.pov, updateParams, startPovFor]);
}
