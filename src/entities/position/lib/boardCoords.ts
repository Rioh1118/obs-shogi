import { BOARD_SIZE } from "@/entities/position/model/board";

/**
 * 盤の升の番号を、筋（`x`）と段（`y`）に変換する。番号は、0が9一、8が1一、9が9二、80が1九である。
 */
export function indexToCoords(index: number): { x: number; y: number } {
  const row = Math.floor(index / 9);
  const col = index % 9;

  const x = 9 - col;
  const y = row + 1;

  return { x, y };
}

export function isValidCoords(x: number, y: number): boolean {
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= 1 &&
    x <= BOARD_SIZE.WIDTH &&
    y >= 1 &&
    y <= BOARD_SIZE.HEIGHT
  );
}

export function coordsToShogiNotation(x: number, y: number): string | null {
  if (!isValidCoords(x, y)) return null;

  const numberToKanji: Record<number, string> = {
    1: "一",
    2: "二",
    3: "三",
    4: "四",
    5: "五",
    6: "六",
    7: "七",
    8: "八",
    9: "九",
  };

  return `${x}${numberToKanji[y]}`;
}
