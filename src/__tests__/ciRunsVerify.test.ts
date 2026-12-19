import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "@/__tests__/walk";

/**
 * CI の `quality` が、`npm run verify` と `npm run verify:rust` の呼ぶ検査を全部走らせること。
 *
 * CI は手順ごとに名前を付けて失敗の場所を見せるため、`verify` 系を呼ばずに中身を写している。
 * 写しなので、`verify` 系に検査を足して CI に足し忘れると、ゲートを迂回して push された分が
 * 緑のまま通る。
 *
 * 向きは片方だけ。CI が `verify` 系に無いもの（`test:hooks`）を余分に走らせるのはよい。
 */

const PACKAGE_JSON = join(REPO_ROOT, "package.json");
const CI = join(REPO_ROOT, ".github", "workflows", "ci.yml");
const VERIFY_SCRIPTS = ["verify", "verify:rust"];

/** `npm test` と `npm run test` を同じ呼び出しとして比べる */
function normalize(command: string): string {
  return command
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^npm test\b/, "npm run test");
}

function verifyCommands(): string[] {
  const scripts = JSON.parse(readFileSync(PACKAGE_JSON, "utf8")).scripts as Record<string, string>;
  return VERIFY_SCRIPTS.flatMap((name) => {
    expect(scripts[name], `package.json に ${name} が無い`).toBeDefined();
    return scripts[name].split("&&").map(normalize);
  });
}

function qualityRuns(): string[] {
  const ci = readFileSync(CI, "utf8");
  const job = /^ {2}quality:\n([\s\S]*?)(?=^ {2}\S)/m.exec(ci);
  expect(job, "ci.yml に quality のジョブが無い").not.toBeNull();
  return [...job![1].matchAll(/^\s+run:\s*(\S.*)$/gm)].map((m) => normalize(m[1]));
}

describe("CI の quality が verify 系の検査を全部走らせる", () => {
  it("verify 系と quality の呼び出しを拾えている", () => {
    expect(verifyCommands().length).toBeGreaterThan(5);
    expect(qualityRuns().length).toBeGreaterThan(5);
  });

  it("verify と verify:rust が呼ぶ検査は、どれも quality の手順にある", () => {
    const runs = new Set(qualityRuns());
    const missing = [...new Set(verifyCommands())].filter((command) => !runs.has(command));

    expect(
      missing,
      "verify 系に足した検査を CI の quality にも足すこと（同じコマンドの `run:` を1手順）",
    ).toEqual([]);
  });
});
