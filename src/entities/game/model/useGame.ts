import { useContext } from "react";
import {
  GameContext,
  GamePositionContext,
  LoadedKifuPathContext,
} from "@/entities/game/model/context";
import type { GamePosition } from "@/entities/game/model/types";

/**
 * 盤と棋譜の状態と操作を返す。返す値は、カーソルの移動と駒の選択のたびに変わるので、棋譜の
 * パスだけを使用する場合は {@link useLoadedKifuPath}、局面だけを使用する場合は {@link
 * useGamePosition} を使用する。
 *
 * @throws {Error} `GameProvider` の外で呼び出した場合
 */
export function useGame() {
  const ctx = useContext(GameContext);
  if (!ctx) throw new Error("useGame must be used within GameProvider");
  return ctx;
}

/**
 * 盤に表示している棋譜のパスを返す。棋譜がない場合は `null` を返す。カーソルの移動と駒の選択では
 * 再レンダリングが発生しない。
 *
 * @throws {Error} `GameProvider` の外で呼び出した場合
 */
export function useLoadedKifuPath(): string | null {
  const path = useContext(LoadedKifuPathContext);
  if (path === undefined) {
    throw new Error("useLoadedKifuPath must be used within GameProvider");
  }
  return path;
}

/**
 * 盤に表示している局面を返す。駒の選択と保存の開始では再レンダリングが発生しない。
 *
 * @throws {Error} `GameProvider` の外で呼び出した場合
 */
export function useGamePosition(): GamePosition {
  const position = useContext(GamePositionContext);
  if (!position) throw new Error("useGamePosition must be used within GameProvider");
  return position;
}
