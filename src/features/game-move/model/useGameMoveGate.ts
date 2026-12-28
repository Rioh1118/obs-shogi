import { useCallback } from "react";
import { colorToSide, isPrefixOf, toUsiMove, type MoveGate } from "@/entities/game";
import { useGameSession } from "@/entities/game-session";

/**
 * 盤の指し手を、対局の指し手として送る `MoveGate` を返す。
 *
 * 記録先の棋譜の盤では、`accept` は常に `false` を返して、盤は指し手を棋譜に追加しない。利用者の手番で、対局の最新の局面の場合だけ、対局に指し手を送る。
 *
 * @param recordPath 記録先の棋譜の絶対パス。`null` の場合は、全部の棋譜で盤が指し手を追加する。
 */
export function useGameMoveGate(recordPath: string | null): MoveGate {
  const { view, submitMove } = useGameSession();

  const accept = useCallback<MoveGate["accept"]>(
    async (move, line) => {
      if (recordPath === null || line.kifuPath !== recordPath) return true;

      if (view.kind !== "live") return false;

      if (!isGameTip(line.usiMoves, view.usiMoves)) return false;

      const side = colorToSide(move.color);
      if (side !== view.toMove) return false;
      if (!view.humanSides.includes(side)) return false;

      const usiMove = toUsiMove(move);
      if (usiMove === null) return false;

      await submitMove(side, usiMove); // async-result-ignored: 盤には拒否の理由を表示する場所がない。採用された指し手は `GameRecordBridge` が盤に表示する
      return false;
    },
    [recordPath, view, submitMove],
  );

  return { accept };
}

function isGameTip(
  lineUsiMoves: readonly string[] | null,
  gameUsiMoves: readonly string[],
): boolean {
  if (lineUsiMoves === null) return false;
  if (lineUsiMoves.length !== gameUsiMoves.length) return false;
  return isPrefixOf(lineUsiMoves, gameUsiMoves);
}
