const TABLE_HEAD_H = 25;
const LINE_H = 20;
const BEST_ROW_PADDING = 8;
const OTHER_ROW_PADDING = 4;
const BEST_MIN_LINES = 3;
const MAX_LINES = 6;
const ROWS_ASSUMED_WHILE_FILLING = 5;

/** 最善手の読み筋の行数。`lines` は、ほかの候補手の読み筋の行数である。 */
export function bestPvLinesFor(lines: number): number {
  return Math.max(BEST_MIN_LINES, lines);
}

function tableHeight(lines: number, rowCount: number): number {
  const best = bestPvLinesFor(lines) * LINE_H + BEST_ROW_PADDING;
  const other = lines * LINE_H + OTHER_ROW_PADDING;
  return TABLE_HEAD_H + best + (rowCount - 1) * other;
}

/** 候補手の表で、全部の候補手が `height`（px）に収まる、読み筋の最大の行数。収まらない場合も1を返す。 */
export function pvLinesFor(height: number, rowCount: number): number {
  const rows = Math.max(ROWS_ASSUMED_WHILE_FILLING, rowCount);
  let lines = 1;
  while (lines < MAX_LINES && tableHeight(lines + 1, rows) <= height) lines += 1;
  return lines;
}
