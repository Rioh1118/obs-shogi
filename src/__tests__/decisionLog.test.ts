import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { REPO_ROOT } from "@/__tests__/walk";

/**
 * `docs/decisions/` の ADR がどれも `docs/decisions/LOG.md` に1行持つこと。
 * 題が `# ADR-NNNN: ` で始まり、番号がファイル名と一致すること（`docs/rules/decisions.md` の R-DEC-14）。
 * ADR を番号で指す所が、実在する ADR を指していること。
 *
 * LOG は決定を時系列で辿る入口で、載っていない ADR は辿る人から見えない。
 * 覆した ADR は消す（R-DEC-14）ので、番号で指したコメントや仕様は黙って行き先を失う。
 */

const DECISIONS = join(REPO_ROOT, "docs/decisions");

/** 走査が空振りして「0件」になったことを「違反が無い」と読ませないための下限 */
const MIN_ADRS = 1;
const MIN_SCANNED = 1000;

/**
 * 書いた時点の写しで、消した ADR を指したままでよいもの。
 * 決定の時系列（LOG）、採用前の案、監査、調べた事実、直された理由の記録、デザインシステムの判断の記録と探索。
 */
const RECORDS = [
  "docs/decisions/LOG.md",
  "docs/proposals/",
  "docs/audits/",
  "docs/IDEAS.md",
  "docs/readability-progress.md",
  "research/",
  ".claude/knowledge/",
  "design-system/decisions/",
  "design-system/explorations/",
  "design-system/CHANGELOG.md",
];

/** 中身を文字として読まないファイル */
const BINARY = /\.(png|jpe?g|gif|ico|icns|webp|woff2?|ttf|otf|db|bin|zip|gz)$/i;

const ADR_REFERENCE = /ADR-(\d{4})/g;

function adrNumbers(): string[] {
  return readdirSync(DECISIONS)
    .map((name) => /^(\d{4})-.*\.md$/.exec(name)?.[1])
    .filter((number): number is string => number !== undefined)
    .sort();
}

function loggedNumbers(log: string): Set<string> {
  return new Set([...log.matchAll(/^.*\| 決定: ADR-(\d{4}) /gm)].map((m) => m[1]));
}

function referencedNumbers(text: string): string[] {
  return [...text.matchAll(ADR_REFERENCE)].map((m) => m[1]);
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

  test("番号で指した ADR が実在する", () => {
    const existing = new Set(adrNumbers());
    const files = execFileSync("git", ["ls-files", "-z"], { cwd: REPO_ROOT, encoding: "utf8" })
      .split("\0")
      .filter((file) => file !== "" && !BINARY.test(file))
      .filter((file) => !RECORDS.some((record) => file.startsWith(record)))
      // 判定のテストに架空の番号を書くので、自分自身は走査しない
      .filter((file) => !file.endsWith("decisionLog.test.ts"));
    expect(files.length, "走査が空振りしている").toBeGreaterThan(MIN_SCANNED);

    const dangling = files.flatMap((file) => {
      let text: string;
      try {
        text = readFileSync(join(REPO_ROOT, file), "utf8");
      } catch {
        // 作業ツリーで消したがまだ索引に残っているファイルと、ディレクトリを指すリンク
        return [];
      }
      return referencedNumbers(text)
        .filter((number) => !existing.has(number))
        .map((number) => `${file}  ADR-${number}`);
    });

    expect(
      dangling,
      "消した ADR を指している。理由の1文を残して番号を消すか、いまの正本（コード・仕様・規則・CONTEXT.md）を指すこと",
    ).toEqual([]);
  });

  test("行の読み取りそのもの", () => {
    const log = [
      "2026-08-29 | 決定: ADR-0003 スケールを決める | Now: 未設定 | 前提: なし",
      "2026-08-30 | 決定: なし | Now: 未設定 | 前提: ADR-0004 を見直した",
    ].join("\n");
    expect([...loggedNumbers(log)]).toEqual(["0003"]);
    expect(referencedNumbers("理由の文（ADR-0004 決定2）と ADR-0019")).toEqual(["0004", "0019"]);
    expect(referencedNumbers("ADR 0004 と ADR-004")).toEqual([]);
  });
});
