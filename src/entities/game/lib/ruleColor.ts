import { Color } from "@/shared/lib/shogi/values";

import type { Side } from "@/entities/game-session";

/**
 * 盤の手番（`Color`）を、Rust と oxshogi に渡す手番（`Side`）に変換する。
 *
 * TODO(#364): `Side` と `Color` の変換を、`entities/game-session` の1組の関数に限定する。
 */
export function colorToSide(color: Color): Side {
  return color === Color.Black ? "black" : "white";
}
