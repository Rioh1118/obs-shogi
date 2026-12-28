import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "@/__tests__/walk";
import { codeOf } from "@/__tests__/sourceText";

const REFUSALS = "src/entities/analysis/model/refusals.ts";
const TESTS = "src/entities/analysis/model/__tests__/provider.test.tsx";

const NAMES = /export const ([A-Za-z_$][\w$]*)\b/g;

// `refusalNeedsRestart` は、拒否の文ではなく、拒否の文から復帰の操作を判定する関数である。
const PARTS = new Set(["refusalNeedsRestart"]);

const read = (rel: string) => readFileSync(join(REPO_ROOT, rel), "utf8");

const withoutImports = (body: string) => body.replace(/import \{[\s\S]*?\} from "[^"]*";/g, "");

const refusalNames = () =>
  [...codeOf(read(REFUSALS)).matchAll(NAMES)].map((m) => m[1]).filter((name) => !PARTS.has(name));

describe("解析の断り", () => {
  test("断りを拾えている", () => {
    expect(refusalNames().length).toBeGreaterThan(2);
  });

  test.each(refusalNames())("%s を踏むテストがある", (name) => {
    const negated = new RegExp(String.raw`\.not\.\w+\(\s*${name}\b`, "g");
    const body = withoutImports(codeOf(read(TESTS))).replace(negated, "");

    expect(
      body.includes(name),
      `${TESTS} で \`${name}\` に触れているのが \`.not.toBe\` だけ。` +
        "踏む筋が無い断りなら、定数ごと落とすこと",
    ).toBe(true);
  });
});
