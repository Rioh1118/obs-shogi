import { useCallback } from "react";
import { colorToSide, isPrefixOf, toUsiMove, type MoveGate } from "@/entities/game";
import { useGameSession } from "@/entities/game-session";

/**
 * 対局中の盤の着手を受ける `MoveGate` を返す。`recordPath` は記録の書き手が持っている記録先で、
 * 持っていなければ `null`。
 *
 * 記録先の棋譜では、盤に手を積ませない。人の手は Rust へ出すだけで、Rust が採った手は
 * 記録の書き手が記録先へ書き、その中身が盤に出る。盤に積むと盤が記録先を保存しようとし、
 * 書き手の書いた消費時間を消す（`docs/spec/features/game-play.md` の「書く時と、書く者」）。
 *
 * 出すのは、対局中で、盤が対局の先端に居て、人が指す側の手番の手だけ。それ以外を出すと
 * Rust の写しと食い違った指し手列で裁定を返すことになり、
 * **呼び直しても直らないまま `RULING_TIMEOUT` で対局が終わる。**
 *
 * 記録先でない棋譜の編集は止めない。対局は棋譜が入れ替わっても走り続ける。
 *
 * どの層がこの判定を持つかは `docs/spec/features/game-play.md` が決めている。
 * `entities/game`（盤）と `entities/game-session`（対局）の2つを束ねるので、
 * 置ける最下層がここ。
 */
export function useGameMoveGate(recordPath: string | null): MoveGate {
  const { view, submitMove } = useGameSession();

  const accept = useCallback<MoveGate["accept"]>(
    async (move, line) => {
      if (recordPath === null || line.kifuPath !== recordPath) return true;

      // 始めている間と、終局して書き手が最後の手を書いている間は、出す先が無い
      if (view.kind !== "live") return false;

      // 盤が対局の先端に居ないなら出さない。遡って分岐を並べるのは
      // 対局中も止めていない普通の操作で、そこで指した手は「次の1手」ではない。
      // 出すと Rust の写しに異物として載り、`continue_game` の突き合わせで
      // 弾かれて**対局そのものが終わる**。
      //
      // 手数では見ない。同じ深さの別の線と区別が付かない（`lineUsiMoves`）
      if (!isGameTip(line.usiMoves, view.usiMoves)) return false;

      const side = colorToSide(move.color);
      if (side !== view.toMove) return false;
      // エンジンが指す側。人が代わりに指すことはできない
      if (!view.humanSides.includes(side)) return false;

      const usiMove = toUsiMove(move);
      // 綴れない手は出さない。**Rust は形として通したうえで、
      // エンジンが解釈できない行を受け取る**
      if (usiMove === null) return false;

      await submitMove(side, usiMove); // async-result-ignored: 盤に断りの出し先が無い。採られた手は記録の書き手が盤に出す
      return false;
    },
    [recordPath, view, submitMove],
  );

  return { accept };
}

/**
 * 盤が対局の線の先端に居るかを返す。綴れない手が混じった線は先端ではない。
 *
 * 棋譜の開始局面からの綴りを丸ごと突き合わせる（Rust の `accept_continue` と同じ形）。
 * **手数で見ない。** 遡って分岐を並べた盤は同じ深さでも別の手順を辿っているので、
 * 深さだけで見ると分岐で指した手が「対局の次の1手」として扱われる。
 */
function isGameTip(
  lineUsiMoves: readonly string[] | null,
  gameUsiMoves: readonly string[],
): boolean {
  if (lineUsiMoves === null) return false;
  if (lineUsiMoves.length !== gameUsiMoves.length) return false;
  return isPrefixOf(lineUsiMoves, gameUsiMoves);
}
