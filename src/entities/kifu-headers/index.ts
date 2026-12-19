/**
 * このスライスの公開 API。名前を明示して列挙する（理由は `entities/file-tree/index.ts`）。
 *
 * 棋譜のヘッダだけを読む。指し手は読まない。読むのは棋譜検索で、
 * 開いた棋譜のヘッダは `entities/kifu` が持つ。
 */
export type { GameInfo, HeaderRead, HeaderRequest } from "@/entities/kifu-headers/model/types";
export { gameInfoOf } from "@/entities/kifu-headers/lib/gameInfo";
export { readKifuHeaders } from "@/entities/kifu-headers/api/tauri";
