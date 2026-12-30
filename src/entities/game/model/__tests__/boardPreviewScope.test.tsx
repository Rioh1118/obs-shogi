// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { Color } from "@/shared/lib/shogi/values";
import { afterEach, expect, test } from "vitest";
import { BoardPreviewScope } from "@/entities/game/model/BoardPreviewScope";
import { GameContext } from "@/entities/game/model/context";
import { useShowHandicapOnBoard } from "@/entities/game/model/handicapOnBoard";
import type { GameContextType } from "@/entities/game/model/types";
import { useGame } from "@/entities/game/model/useGame";
import type { HandicapPreset } from "@/entities/kifu/model/handicap";

const GAME = {
  state: { selectedPosition: { kind: "square" }, promotionAsk: null, trial: null },
  view: {
    pieces: null,
    currentTurn: Color.Black,
    currentSfen: "棋譜の局面",
    lastMove: { to: { x: 7, y: 6 } },
    legalMoves: [{ to: { x: 7, y: 6 } }],
    trial: null,
  },
} as unknown as GameContextType;

function Panel({ preset }: { preset: HandicapPreset | null }) {
  useShowHandicapOnBoard(preset);
  return null;
}

function Shown() {
  const { state, view } = useGame();
  const parts = [
    view.currentSfen,
    `最後の手${view.lastMove ? "あり" : "なし"}`,
    `動かせるマス${view.legalMoves.length}`,
    `選択${state.selectedPosition ? "あり" : "なし"}`,
  ];
  return <output>{parts.join(" / ")}</output>;
}

const tree = (panel: HandicapPreset | null | undefined) => (
  <GameContext.Provider value={GAME}>
    <BoardPreviewScope>
      <Shown />
    </BoardPreviewScope>
    {panel !== undefined && <Panel preset={panel} />}
  </GameContext.Provider>
);

const OF_KIFU = "棋譜の局面 / 最後の手あり / 動かせるマス1 / 選択あり";

afterEach(cleanup);

test("手合割の指定がある間だけ、その局面を操作できない状態で表示する", () => {
  const { rerender } = render(tree(undefined));
  expect(screen.getByRole("status").textContent).toBe(OF_KIFU);

  rerender(tree("KA"));
  expect(screen.getByRole("status").textContent).toBe(
    "lnsgkgsnl/1r7/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1 / 最後の手なし / 動かせるマス0 / 選択なし",
  );

  rerender(tree(null));
  expect(screen.getByRole("status").textContent).toBe(OF_KIFU);

  rerender(tree("KY"));
  rerender(tree(undefined));
  expect(screen.getByRole("status").textContent).toBe(OF_KIFU);
});
