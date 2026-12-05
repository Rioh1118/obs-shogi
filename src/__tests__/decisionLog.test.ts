import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { REPO_ROOT } from "./walk";

/**
 * `docs/decisions/` の ADR がどれも `docs/decisions/LOG.md` に1行持つこと。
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

  test("行の読み取りそのもの", () => {
    const log = [
      "2026-08-29 | 決定: ADR-0003 スケールを決める | Now: 未設定 | 前提: なし",
      "2026-08-30 | 決定: なし | Now: 未設定 | 前提: ADR-0004 を見直した",
    ].join("\n");
    expect([...loggedNumbers(log)]).toEqual(["0003"]);
  });
});
