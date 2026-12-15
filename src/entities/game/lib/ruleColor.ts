/**
 * 盤の手番の綴りを、外へ出す綴りへ写す。同じ「先手／後手」を2つの型が持っている。
 *
 * | 綴り                            | 誰のものか                                                         |
 * | ------------------------------- | ------------------------------------------------------------------ |
 * | `Color`（`0` / `1`）            | 盤の表示と合法手（`GameView.currentTurn`）                         |
 * | `Side`（`"black"` / `"white"`） | Rust との境界（`endGameByRule` の `winner`）と、oxshogi の手番の値 |
 *
 * **外へ出すのは `Side`。** `Color.Black` は `0` なので、
 * 引き分けを `null` で表す欄に入れると `winner ? … : 引き分け` が
 * 先手勝ちを引き分けに潰す。tsc は通す。`Side` は両方とも真値なので潰れない。
 *
 * TODO(#364): `Side` と `Color` の変換を `entities/game-session` の1組に閉じる。
 */
import { Color } from "@/shared/lib/shogi/values";

import type { Side } from "@/entities/game-session";

export function colorToSide(color: Color): Side {
  return color === Color.Black ? "black" : "white";
}
