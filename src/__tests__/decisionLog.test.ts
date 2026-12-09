import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { REPO_ROOT } from "./walk";

/**
 * `docs/decisions/` の ADR がどれも `docs/decisions/LOG.md` に1行持つこと。
 * 題が `# ADR-NNNN: ` で始まり、番号がファイル名と一致すること（`docs/rules/decisions.md` の R-DEC-14）。
 *
 * LOG は決定を時系列で辿る入口で、載っていない ADR は辿る人から見えない。
 */

const DECISIONS = join(REPO_ROOT, "docs/decisions");

/** 走査が空振りして「0件」になったことを「違反が無い」と読ませないための下限 */
const MIN_ADRS = 15;

function adrNumbers(): string[] {
  return readdirSync(DECISIONS)
    .map((name) => /^(\d{4})-.*\.md$/.exec(name)?.[1])
    .filter((number): number is string => number !== undefined)
    .sort();
}

function loggedNumbers(log: string): Set<string> {
  return new Set([...log.matchAll(/^.*\| 決定: ADR-(\d{4}) /gm)].map((m) => m[1]));
}

describe("ADR と決定の記録", () => {
  test("どの ADR も LOG.md に `決定: ADR-NNNN` の行を持つ", () => {
    const adrs = adrNumbers();
    expect(adrs.length, "走査が空振りしている").toBeGreaterThanOrEqual(MIN_ADRS);

    const logged = loggedNumbers(readFileSync(join(DECISIONS, "LOG.md"), "utf8"));
    const missing = adrs.filter((number) => !logged.has(number));
    expect(missing, "ADR を足したら docs/decisions/LOG.md に1行足すこと").toEqual([]);
  });

  test("どの ADR も題を `# ADR-NNNN: ` で始め、番号がファイル名と一致する", () => {
    const adrs = adrNumbers();
    expect(adrs.length, "走査が空振りしている").toBeGreaterThanOrEqual(MIN_ADRS);

    const mismatched = readdirSync(DECISIONS)
      .filter((name) => /^\d{4}-.*\.md$/.test(name))
      .filter((name) => {
        const title = readFileSync(join(DECISIONS, name), "utf8").split("\n", 1)[0];
        return !title.startsWith(`# ADR-${name.slice(0, 4)}: `);
      });
    expect(mismatched, "題は docs/rules/decisions.md の R-DEC-14 の形にすること").toEqual([]);
  });

  test("行の読み取りそのもの", () => {
    const log = [
      "2026-08-29 | 決定: ADR-0003 スケールを決める | Now: 未設定 | 前提: なし",
      "2026-08-30 | 決定: なし | Now: 未設定 | 前提: ADR-0004 を見直した",
    ].join("\n");
    expect([...loggedNumbers(log)]).toEqual(["0003"]);
  });
});
