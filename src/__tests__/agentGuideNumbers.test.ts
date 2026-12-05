import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "./walk";

/** 毎回読まれる手引き。ここに書いた実測値は、書いた瞬間から現物と離れる */
const GUIDES = [
  "CLAUDE.md",
  "REVIEW.md",
  ...readdirSync(join(REPO_ROOT, ".claude", "rules"))
    .filter((name) => name.endsWith(".md"))
    .map((name) => `.claude/rules/${name}`),
];

const DURATION = /\d+(?:\.\d+)?\s*(?:秒|分間|ms\b)/;
const TEST_COUNT = /[1-9]\d*\s*(?:passed\b|件のテスト|本のテスト)/;

function offenders(pattern: RegExp): string[] {
  return GUIDES.flatMap((rel) =>
    readFileSync(join(REPO_ROOT, rel), "utf8")
      .split("\n")
      .flatMap((line, index) =>
        pattern.test(line) ? [`${rel}:${index + 1}  ${line.trim()}`] : [],
      ),
  );
}

describe("毎回読まれる手引きに実測値を書いていない", () => {
  it("手引きを読めている", () => {
    expect(GUIDES.length).toBeGreaterThanOrEqual(3);
  });

  it("所要時間が無い", () => {
    expect(
      offenders(DURATION),
      "所要時間を書くと現物と離れる。知りたいときは `time npm run verify` で取ること",
    ).toEqual([]);
  });

  it("テストの件数が無い", () => {
    expect(
      offenders(TEST_COUNT),
      "テストの件数を書くと現物と離れる。TS は `npm run test` の末尾で取ること（Rust は総計を印字しない）",
    ).toEqual([]);
  });

  it("綴りの判定そのもの", () => {
    expect(DURATION.test("`verify` は「約8秒」と書いてあった時期に実測 84 秒だった")).toBe(true);
    expect(DURATION.test("2周で止める")).toBe(false);
    expect(TEST_COUNT.test("Tests  4466 passed")).toBe(true);
    expect(TEST_COUNT.test("末尾は doc-test の `0 passed`")).toBe(false);
  });
});
