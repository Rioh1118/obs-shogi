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
  /** 後手の駒台の脇（名前の盤から遠い側）に置くもの。対局の時計が入る */
  goteAside?: ReactNode;
  /** 先手の駒台の脇に置くもの */
  senteAside?: ReactNode;
};

/**
 * 駒台の脇の区画。盤を回したときは中身だけを回し戻す（駒台の見出しと同じ）。
 * 中身が何も描かない間（対局していない間）は、区画も出さない（`GameBoard.scss` の `:empty`）
 */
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

/**
 * 盤と2つの駒台と対局者名を並べ、後手が手前のときは全体を回す。
 *
 * 盤の向きと対局者名は自分で取り、呼び出し側は区画の中身だけを渡す。
 * **対局者名は盤に載っている棋譜から取る**（`view.kifu`）。ツリーが開いたと言っている
 * 棋譜から取ると、盤に載せられなかったときに駒の並びと対局者名が別の棋譜になる。
 */
export default function GameBoard({ topLeft, center, bottomRight, goteAside, senteAside }: Props) {
  const { view } = useGame();
  const { isGotePov } = useBoardOrientation();
  const isSenteTurn = view.currentTurn === Color.Black;
  // 欄名と欠けの判定は `playerNames` が持つ。ここで別に書くと、同じ棋譜について
  // ヘッダと盤で違う答えが出る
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
