import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, test } from "vitest";
import { REPO_ROOT } from "@/__tests__/walk";

/**
 * 受入条件を定義する仕様書が、`/spec-to-issues` と実装が読める形でそれを持っているか。
 *
 * 定義の行は `- AC-<ID>: ` の1つの形だけにする。形が割れると、Issue へ割るときと
 * 追跡表を埋めるときに、どれが定義でどれが参照かを読み分けられない。
 * 定義する仕様書は `## 追跡表` を持つ。空の欄が、与件の漏れと頼まれていない機能を見せる。
 */

const SPEC_ROOT = join(REPO_ROOT, "docs/spec");

const DEFINITION = /^- AC-[A-Z]*\d+: /m;

/** 定義に見えるが、決めた形でない行。太字の箇条書き、表の先頭の列、裸の行頭 */
const OTHER_DEFINITION =
  /^(?:\s*[-*]\s+\*\*AC-[A-Z]*\d+|\|\s*AC-[A-Z]*\d+\s*\||AC-[A-Z]*\d+[:：])/m;

const TRACE_HEADING = /^## 追跡表$/m;

/** 走査が空振りして「0件」になったことを「違反が無い」と読ませないための下限 */
const MIN_SPECS = 20;
const MIN_DEFINING_SPECS = 3;

function specs(dir = SPEC_ROOT): { path: string; text: string }[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return specs(path);
    if (!entry.name.endsWith(".md")) return [];
    return [{ path: relative(REPO_ROOT, path), text: readFileSync(path, "utf8") }];
  });
}

function otherDefinitionsIn(text: string): string[] {
  return text.split("\n").filter((line) => OTHER_DEFINITION.test(line));
}

describe("仕様書の受入条件", () => {
  test("定義の行は `- AC-<ID>: ` の形だけ", () => {
    const found = specs();
    expect(found.length, "走査が空振りしている").toBeGreaterThanOrEqual(MIN_SPECS);

    const offenders = found.flatMap(({ path, text }) =>
      otherDefinitionsIn(text).map((line) => `${path}: ${line.slice(0, 60)}`),
    );
    expect(offenders, "受入条件は `- AC-<ID>: <文>` の1行で定義すること").toEqual([]);
  });

  test("受入条件を定義する仕様書は `## 追跡表` を持つ", () => {
    const defining = specs().filter(({ text }) => DEFINITION.test(text));
    expect(defining.length, "走査が空振りしている").toBeGreaterThanOrEqual(MIN_DEFINING_SPECS);

    const withoutTrace = defining
      .filter(({ text }) => !TRACE_HEADING.test(text))
      .map(({ path }) => path);
    expect(withoutTrace, "仕様の受入条件と与件・テストを対応させる `## 追跡表` を置くこと").toEqual(
      [],
    );
  });

  test("形の判定そのもの", () => {
    expect(DEFINITION.test("- AC-1: 押すと開く")).toBe(true);
    expect(DEFINITION.test("- AC-E1: 読む")).toBe(true);
    expect(otherDefinitionsIn("- **AC-E1** 読む")).toHaveLength(1);
    expect(otherDefinitionsIn("| AC-1  | 押すと開く |")).toHaveLength(1);
    expect(otherDefinitionsIn("AC-1: 押すと開く")).toHaveLength(1);
    expect(otherDefinitionsIn("| A1・G13 | AC-1〜AC-3 | テスト |")).toEqual([]);
    expect(otherDefinitionsIn("AC-E1〜AC-E4 → #743")).toEqual([]);
    expect(otherDefinitionsIn("- AC-1: 押すと開く")).toEqual([]);
  });
});
