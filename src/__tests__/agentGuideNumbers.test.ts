import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "@/__tests__/walk";

const GUIDES = [
  "CLAUDE.md",
  "REVIEW.md",
  ...readdirSync(join(REPO_ROOT, ".claude", "rules"))
    .filter((name) => name.endsWith(".md"))
    .map((name) => `.claude/rules/${name}`),
];

const DURATION = /\d+(?:\.\d+)?\s*(?:秒|分(?!の)|時間|ms\b|sec\b|min\b)/;
const TEST_COUNT =
  /[1-9][\d,]*\s*(?:passed\b|tests?\b|件のテスト|本のテスト)|テスト[^。\n]{0,8}?[1-9][\d,]*\s*(?:件|本)/;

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
    expect(GUIDES.length, "手引きを拾えていない。走査が空振りしている").toBeGreaterThanOrEqual(3);
  });

  it("所要時間が無い", () => {
    expect(
      offenders(DURATION),
      "所要時間は書いた瞬間から現物と離れる。消して、知りたいときは `time npm run verify` で取ること",
    ).toEqual([]);
  });

  it("テストの件数が無い", () => {
    expect(
      offenders(TEST_COUNT),
      "テストの件数は書いた瞬間から現物と離れる。消して、TS は `npm run test` の末尾で取ること（Rust は総計を印字しない）",
    ).toEqual([]);
  });

  it("綴りの判定", () => {
    for (const hit of [
      "実測 84 秒だった",
      "約2分かかる",
      "1.5 時間",
      "Tests  4466 passed",
      "テストは 4466 件",
      "4,466 tests",
    ]) {
      expect(DURATION.test(hit) || TEST_COUNT.test(hit), hit).toBe(true);
    }
    for (const miss of [
      "2周で止める",
      "Nit は3件まで",
      "末尾は doc-test の `0 passed`",
      "3分の1",
    ]) {
      expect(DURATION.test(miss) || TEST_COUNT.test(miss), miss).toBe(false);
    }
  });
});
