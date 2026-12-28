import type { KifuFormat } from "@/entities/kifu/model/kifu";

export type LineOutsideMovelessKifu = {
  lineNumber: number;
  text: string;
};

const KIF_HEADER = /^[^ ：:]+：/;
const KIF_HEADER_WITH_ASCII_COLON = /^[^\p{ASCII}：:]+:/u;
const KIF_MOVE_SECTION_HEADING = /^手数-+指手-+/;
const KIF_DIAGRAM_MOVE_NUMBER = /^手数＝/;
const KIF_BOARD_FILE_NUMBERS = /^[\s１-９]+$/;
const KIF_BOARD_FRAME = /^\+-+\+$/;
const KIF_BOARD_RANK = /^\|.*\|[一二三四五六七八九]$/;
const KIF_SIDE_TO_MOVE = /^(先手番|後手番|上手番|下手番)$/;
const KIF_COMMENT_OR_BOOKMARK = /^[#*&]/;

const KIF_LINES_WITHOUT_MOVES = [
  KIF_HEADER,
  KIF_HEADER_WITH_ASCII_COLON,
  KIF_MOVE_SECTION_HEADING,
  KIF_DIAGRAM_MOVE_NUMBER,
  KIF_BOARD_FILE_NUMBERS,
  KIF_BOARD_FRAME,
  KIF_BOARD_RANK,
  KIF_SIDE_TO_MOVE,
  KIF_COMMENT_OR_BOOKMARK,
];

const CSA_COMMENT = /^'/;
const CSA_VERSION = /^V/;
const CSA_PLAYER_NAME = /^N[+-]/;
const CSA_INFORMATION = /^\$/;
const CSA_POSITION = /^P[I1-9+-]/;
const CSA_SIDE_TO_MOVE = /^[+-]$/;

const CSA_LINES_WITHOUT_MOVES = [
  CSA_COMMENT,
  CSA_VERSION,
  CSA_PLAYER_NAME,
  CSA_INFORMATION,
  CSA_POSITION,
  CSA_SIDE_TO_MOVE,
];

const LINES_WITHOUT_MOVES: Record<Exclude<KifuFormat, "jkf">, readonly RegExp[]> = {
  kif: KIF_LINES_WITHOUT_MOVES,
  ki2: KIF_LINES_WITHOUT_MOVES,
  csa: CSA_LINES_WITHOUT_MOVES,
};

/**
 * 指し手がない棋譜には記載されない行のうち、最初の行を返す。`lineNumber` は1から数える。該当する
 * 行がない場合は `null` を返す。
 *
 * 指し手がない棋譜に記載できる行は、棋譜の情報、開始局面、手番、指し手の見出し、コメントである。JKF
 * は検査しないで、`null` を返す。
 */
export function firstLineOutsideMovelessKifu(
  text: string,
  format: KifuFormat,
): LineOutsideMovelessKifu | null {
  if (format === "jkf") return null;
  const allowed = LINES_WITHOUT_MOVES[format];

  const lines = text.split(/\r?\n/);
  for (const [index, raw] of lines.entries()) {
    const line = raw.trimEnd();
    if (line.trim() === "") continue;
    if (!allowed.some((pattern) => pattern.test(line))) {
      return { lineNumber: index + 1, text: line };
    }
  }
  return null;
}
