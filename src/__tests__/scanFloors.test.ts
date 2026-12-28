import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { describe, expect, test } from "vitest";
import { codeOf } from "@/__tests__/sourceText";
import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";

const WALKS = /\b(?:sourceFiles|tsFiles|scssFiles|rustRoots|workflowFiles|readdirSync)\(/;

const FLOOR = /\.toBeGreaterThan(?:OrEqual)?\(/;

const MIN_WALKING_TESTS = 40;

function walkingTests(): { path: string; code: string }[] {
  return tsFiles(SRC, { includeTests: true })
    .filter((path) => /\.test\.tsx?$/.test(path))
    .map((path) => ({ path: relative(REPO_ROOT, path), code: codeOf(readFileSync(path, "utf8")) }))
    .filter(({ code }) => WALKS.test(code));
}

describe("走査型のテストの下限", () => {
  test("ファイルを歩くテストは、数の下限を assertion に持つ", () => {
    const tests = walkingTests();
    expect(tests.length, "走査が空振りしている").toBeGreaterThanOrEqual(MIN_WALKING_TESTS);

    const withoutFloor = tests.filter(({ code }) => !FLOOR.test(code)).map(({ path }) => path);
    expect(withoutFloor, "歩いた数に `toBeGreaterThanOrEqual(MIN_…)` の下限を置くこと").toEqual([]);
  });

  test("判定そのもの", () => {
    expect(WALKS.test("for (const f of scssFiles(SRC)) {}")).toBe(true);
    expect(WALKS.test("readdirSync(dir)")).toBe(true);
    expect(WALKS.test("const files = tsFiles;")).toBe(false);
    expect(FLOOR.test("expect(n).toBeGreaterThanOrEqual(MIN);")).toBe(true);
    expect(FLOOR.test("expect(n).toBe(MIN);")).toBe(false);
  });
});
