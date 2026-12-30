import { useMemo, type ReactNode } from "react";
import { buildCursorView } from "@/entities/game/lib/cursorView";
import { GameContext } from "@/entities/game/model/context";
import { useHandicapOnBoard } from "@/entities/game/model/handicapOnBoard";
import type { GameContextType } from "@/entities/game/model/types";
import { useGame } from "@/entities/game/model/useGame";
import { ROOT_CURSOR } from "@/entities/kifu/model/cursor";
import type { HandicapPreset } from "@/entities/kifu/model/handicap";

function withHandicap(game: GameContextType, preset: HandicapPreset): GameContextType {
  const jkf = { header: {}, initial: { preset }, moves: [{}] };
  const { pieces, currentTurn, currentSfen } = buildCursorView(jkf, ROOT_CURSOR, null);
  return {
    ...game,
    state: { ...game.state, selectedPosition: null, promotionAsk: null, trial: null },
    view: {
      ...game.view,
      pieces,
      currentTurn,
      currentSfen,
      lastMove: null,
      legalMoves: [],
      trial: null,
    },
  };
}

/**
 * `useShowHandicapOnBoard` が指定した局面を、`children` の盤と駒台に表示する領域。
 *
 * 棋譜の状態は変更しないので、指定がなくなると、元の局面の表示に戻る。
 */
export function BoardPreviewScope({ children }: { children: ReactNode }) {
  const game = useGame();
  const preset = useHandicapOnBoard();
  const value = useMemo(() => (preset ? withHandicap(game, preset) : game), [game, preset]);

  return <GameContext.Provider value={value}>{children}</GameContext.Provider>;
}
