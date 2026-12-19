import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { describe, expect, it } from "vitest";
import { SRC, scssFiles, tsFiles } from "@/__tests__/walk";

/**
 * 滑らかに流す所は、動きを減らす設定を見る。
 *
 * 設定が入っていれば、滑らせずその場で送る（WCAG 2.3.3、デザインシステムの原則5）。
 * 前例は棋譜の一覧の `revealRow`（`widgets/kifu-stream/ui/KifuStreamList.tsx`）。
 */
const SMOOTH = /["'`]smooth["'`]/;
const REDUCED_MOTION = "prefers-reduced-motion";

/** 型の宣言の中の `"smooth"` は流さないので数えない */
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

    // 見ている所が1つも無くなったら、走査が外れている
    expect(smooth.length).toBeGreaterThan(0);
    expect(
      ignoring,
      `滑らかに流すなら ${REDUCED_MOTION} を見て、設定があれば "auto" にする`,
    ).toEqual([]);
  });

  // 滑らかに流すかは TS で決め、動きを減らす設定を見る所を TS の中だけに留める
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
