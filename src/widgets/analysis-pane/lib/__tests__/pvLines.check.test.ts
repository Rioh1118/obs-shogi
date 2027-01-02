import { join } from "node:path";
import { pathToFileURL } from "node:url";
import * as sass from "sass";
import { describe, expect, test } from "vitest";
import { SRC } from "@/__tests__/walk";
import { pvLinesFor } from "@/widgets/analysis-pane/lib/pvLines";

const ROOT_FONT_PX = 10;

function tokenPx(expression: string): number {
  const { css } = sass.compileString(`@use "@/index.scss" as index; a { b: ${expression}; }`, {
    importers: [
      {
        findFileUrl: (url) =>
          url.startsWith("@/") ? pathToFileURL(join(SRC, url.slice(2))) : null,
      },
    ],
  });
  return Number.parseFloat(css.split("b:")[1]) * ROOT_FONT_PX;
}

const HEAD = tokenPx("index.$table-head-height");
const LINE = Math.round(tokenPx("index.$font-body * index.$line-body"));
const SPACE = tokenPx("index.$space-1");

function tableHeightInScss(lines: number, rows: number): number {
  const best = Math.max(3, lines) * LINE + 2 * SPACE;
  return HEAD + best + (rows - 1) * (lines * LINE + SPACE);
}

describe("読み筋の行数", () => {
  test.each([
    [5, 2],
    [5, 3],
    [5, 6],
    [8, 2],
    [8, 4],
  ])("候補手が%i本の場合は、%i行で表示する表が収まる高さから、その行数にする", (rows, lines) => {
    const height = tableHeightInScss(lines, rows);

    expect(pvLinesFor(height, rows)).toBe(lines);
    expect(pvLinesFor(height - 0.1, rows)).toBe(lines - 1);
  });

  test("候補手が収まらない高さでも、1行は表示する", () => {
    expect(pvLinesFor(0, 8)).toBe(1);
  });

  test("高さが余っても、6行より増やさない", () => {
    expect(pvLinesFor(5000, 5)).toBe(6);
  });

  test("候補手が5本まで増える間は、行数を変えない", () => {
    const height = tableHeightInScss(2, 5);

    expect([0, 1, 2, 3, 4, 5].map((rows) => pvLinesFor(height, rows))).toEqual([2, 2, 2, 2, 2, 2]);
  });
});
