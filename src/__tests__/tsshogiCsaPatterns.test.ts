import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, test } from "vitest";

const FIXTURE = resolve(__dirname, "../../src-tauri/tests/fixtures/tsshogi_csa_patterns.json");
const TSSHOGI_CSA = resolve(__dirname, "../../node_modules/tsshogi/dist/esm/csa.mjs");

function patternsFromTsshogi(): string[] {
  const source = readFileSync(TSSHOGI_CSA, "utf8");
  return source
    .split("\n")
    .map((line) => /^pattern: \/(.*)\/,$/.exec(line.trim())?.[1])
    .filter((body): body is string => body !== undefined);
}

describe("tsshogi の CSA 行パターン", () => {
  test("fixture が、インストール済みの tsshogi と一致する", () => {
    const installed = patternsFromTsshogi();

    expect(
      installed.length,
      "tsshogi からパターンを取り出せなくなった。`csa.mjs` の書き方が変わった可能性がある",
    ).toBeGreaterThan(8);

    const fixture = JSON.parse(readFileSync(FIXTURE, "utf8")) as { patterns: string[] };

    expect(
      fixture.patterns,
      "fixture が古い。作り直したうえで、Rust の `viewer_refuses` が断る範囲も見直すこと",
    ).toEqual(installed);
  });

  test("パターンが Rust の regex でも読める形になっている", () => {
    const jsOnly = /\(\?[=!<]/;
    for (const body of patternsFromTsshogi()) {
      expect(jsOnly.test(body), `Rust の regex が受けない記法が入った: /${body}/`).toBe(false);
    }
  });
});
