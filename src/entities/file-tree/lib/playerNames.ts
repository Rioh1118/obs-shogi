import type { KifuCreationOptions } from "@/entities/kifu/model/kifu";

export type PlayerNames = { black: string; white: string };

export const NO_PLAYER_NAMES: PlayerNames = { black: "", white: "" };

/** 棋譜のファイルに書き込む対局者の名前を返す。空白だけの名前は書き込まない。 */
export function gameInfoOf({ black, white }: PlayerNames): KifuCreationOptions["gameInfo"] {
  return { black: black.trim() || undefined, white: white.trim() || undefined };
}
