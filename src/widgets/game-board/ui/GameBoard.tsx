import { Color } from "@/shared/lib/shogi/values";
import type { ReactNode } from "react";
import "@/widgets/game-board/ui/GameBoard.scss";
import HandHeader from "@/widgets/game-board/ui/HandHeader";
import { useGame } from "@/entities/game";
import { NO_PLAYER_NAMES } from "@/entities/kifu/lib/playerNames";
import { useBoardOrientation } from "@/features/board-orientation";

type Props = {
  topLeft: ReactNode;
  center: ReactNode;
  bottomRight: ReactNode;
  /** 後手の対局者名に対して、駒台と反対の側に表示する内容。 */
  goteAside?: ReactNode;
  /** 先手の対局者名に対して、駒台と反対の側に表示する内容。 */
  senteAside?: ReactNode;
};

function BoardAside({
  side,
  rotated,
  children,
}: {
  side: "sente" | "gote";
  rotated: boolean;
  children: ReactNode;
}) {
  if (children === undefined || children === null) return null;
  return (
    <div
      className={`game-board__aside game-board__aside--${side}${
        rotated ? " game-board__aside--counterRotate" : ""
      }`}
    >
      {children}
    </div>
  );
}

export default function GameBoard({ topLeft, center, bottomRight, goteAside, senteAside }: Props) {
  const { view } = useGame();
  const { isGotePov } = useBoardOrientation();
  const isSenteTurn = view.currentTurn === Color.Black;
  const { sente: senteName, gote: goteName } = view.kifu?.playerNames() ?? NO_PLAYER_NAMES;

  const gotePlacement = isGotePov ? "bottom" : "top";
  const sentePlacement = isGotePov ? "top" : "bottom";

  return (
    <div className={`game-board ${isGotePov ? "game-board--rotated" : ""}`}>
      <div className="game-board__cluster">
        <div className="game-board__hand game-board__hand--topLeft">
          {topLeft}
          <HandHeader
            side="gote"
            name={goteName}
            boardRotated={isGotePov}
            placement={gotePlacement}
            isTurn={!isSenteTurn}
          />
          <BoardAside side="gote" rotated={isGotePov}>
            {goteAside}
          </BoardAside>
        </div>

        <div className="game-board__board">{center}</div>

        <div className="game-board__hand game-board__hand--bottomRight">
          <BoardAside side="sente" rotated={isGotePov}>
            {senteAside}
          </BoardAside>
          <HandHeader
            side="sente"
            name={senteName}
            boardRotated={isGotePov}
            placement={sentePlacement}
            isTurn={isSenteTurn}
          />
          {bottomRight}
        </div>
      </div>
    </div>
  );
}
