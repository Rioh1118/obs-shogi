import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { describe, expect, it } from "vitest";
import { SRC, scssFiles, tsFiles } from "@/__tests__/walk";

const SMOOTH = /["'`]smooth["'`]/;
const REDUCED_MOTION = "prefers-reduced-motion";

function smoothOutsideTypes(source: string): boolean {
  return source
    .split("\n")
    .some((line) => SMOOTH.test(line) && !/^\s*(export\s+)?type\s/.test(line));
}

describe("滑らかに流す所", () => {
  const files = tsFiles(SRC, { includeTests: false });

  it("走査が0件になっていない", () => {
    expect(files.length).toBeGreaterThan(300);
  });

  it("滑らかに流すファイルは、動きを減らす設定を見る", () => {
    const smooth = files.filter((path) => smoothOutsideTypes(readFileSync(path, "utf8")));
    const ignoring = smooth
      .filter((path) => !readFileSync(path, "utf8").includes(REDUCED_MOTION))
      .map((path) => relative(SRC, path).replace(/\\/g, "/"));

    expect(smooth.length).toBeGreaterThan(0);
    expect(
      ignoring,
      `滑らかに流すなら ${REDUCED_MOTION} を見て、設定があれば "auto" にする`,
    ).toEqual([]);
  });

  it("SCSS で scroll-behavior を smooth にしない", () => {
    const found = scssFiles(SRC)
      .filter((path) => /scroll-behavior\s*:\s*smooth/.test(readFileSync(path, "utf8")))
      .map((path) => relative(SRC, path).replace(/\\/g, "/"));

    expect(found).toEqual([]);
  });

  it.each([
    ['el.scrollTo({ top: 0, behavior: "smooth" });', true],
    ["el.scrollTo({ top: 0, behavior: `smooth` });", true],
    ['type Behavior = "auto" | "smooth";', false],
    ['export type Behavior = "auto" | "smooth";', false],
  ])("%s を滑らかに流す所と数えるか: %s", (source, expected) => {
    expect(smoothOutsideTypes(source)).toBe(expected);
  });
});
