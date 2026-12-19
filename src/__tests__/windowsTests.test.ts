import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, rustRoots, sourceFiles } from "@/__tests__/walk";

/**
 * Windows でだけ組むテストが、CI の `Tests on Windows` で実際に走ること。
 *
 * 手元の検証は macOS だけを通り、`quality` の `cargo test` は Ubuntu でしか走らない。
 * `#[cfg(windows)]` のテストは、Windows のジョブが選ばなければ**どこでも1度も走らずに緑で残る**。
 * Windows のジョブは `fs` の crate を全部と、ほかの crate のテストを名前の `windows` で選ぶ
 * （`.github/workflows/ci.yml` の `windows-tests`）。だからここでは2つを見る。
 *
 * 1. Windows のジョブが、`fs` の crate と、名前の `windows` でテストを選んでいる
 * 2. `fs` の外で、Windows でだけ組むテストの関数か `mod` が、名前に `windows` を含む
 *
 * 見るのは `#[cfg(windows)]` と `#[cfg(all(test, windows))]` の綴りだけ。
 * `#[cfg(not(unix))]` のように別の綴りで Windows に限ったものは拾わない。
 */

const FILTER = "windows";
const WINDOWS_ONLY = /^#\[cfg\((?:all\(test,\s*windows\)|windows)\)\]$/;
const TEST_ATTRIBUTE = /^#\[(?:test|tokio::test\b[^\]]*)\]$/;
const ITEM = /^(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(fn|mod)\s+(\w+)/;

function windowsJobSteps(): string[] {
  const ci = readFileSync(join(REPO_ROOT, ".github", "workflows", "ci.yml"), "utf8");
  const job = /^ {2}windows-tests:\n([\s\S]*?)(?=^ {2}\S)/m.exec(ci);
  expect(job, "ci.yml に windows-tests のジョブが無い").not.toBeNull();
  return job![1]
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => !line.startsWith("#") && /\bcargo\s+test\b/.test(line));
}

type Found = { where: string; name: string };

/** Windows でだけ組むテストの項目（`#[test]` の関数か、テストを持つ `mod`） */
function windowsOnlyTests(path: string): Found[] {
  const lines = readFileSync(path, "utf8").split("\n");
  const found: Found[] = [];
  lines.forEach((line, at) => {
    if (!WINDOWS_ONLY.test(line.trim())) return;
    let first = at;
    while (first > 0 && lines[first - 1].trim().startsWith("#[")) first--;
    let next = at + 1;
    while (next < lines.length && lines[next].trim().startsWith("#[")) next++;
    const attributes = lines.slice(first, next).map((l) => l.trim());
    const item = ITEM.exec(lines[next]?.trim() ?? "");
    if (!item) return;
    const [, kind, name] = item;
    const isTest =
      kind === "fn"
        ? attributes.some((a) => TEST_ATTRIBUTE.test(a))
        : attributes.some((a) => /\btest\b/.test(a)) || modHasTests(lines, next);
    if (isTest) {
      found.push({ where: `${relative(REPO_ROOT, path)}:${next + 1}`, name });
    }
  });
  return found;
}

/** `mod` の本体（同じ字下げの `}` まで）に `#[test]` があるか */
function modHasTests(lines: string[], at: number): boolean {
  const indent = lines[at].length - lines[at].trimStart().length;
  for (let i = at + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === "}" && line.length - line.trimStart().length === indent) return false;
    if (TEST_ATTRIBUTE.test(line.trim())) return true;
  }
  return false;
}

describe("Windows でだけ組むテストが CI で走る", () => {
  it("Windows のジョブが fs の crate と、名前の windows でテストを選ぶ", () => {
    const steps = windowsJobSteps();
    expect(
      steps.some((s) => /\s-p\s+fs\b/.test(s)),
      steps.join("\n"),
    ).toBe(true);
    expect(
      steps.some((s) => new RegExp(`\\s--\\s+(?:\\S+\\s+)*${FILTER}\\b`).test(s)),
      steps.join("\n"),
    ).toBe(true);
  });

  it("fs の外の Windows でだけ組むテストは、名前に windows を含む", () => {
    const fsCrate = join(REPO_ROOT, "src-tauri", "crates", "fs");
    const files = rustRoots()
      .filter((root) => !root.startsWith(fsCrate))
      .flatMap((root) => sourceFiles(root))
      .filter((path) => path.endsWith(".rs"));
    expect(files.length).toBeGreaterThan(100);

    const tests = files.flatMap(windowsOnlyTests);
    // 0件を「漏れが無い」と読ませない。engine/launchable.rs の on_windows がある
    expect(tests.length, "Windows でだけ組むテストが1つも見つからない").toBeGreaterThan(0);
    expect(
      tests
        .filter(({ name }) => !name.includes(FILTER))
        .map(({ where, name }) => `${where}: ${name}`),
      "Tests on Windows は名前の windows で選ぶ。外れると Windows でもほかの OS でも走らない",
    ).toEqual([]);
  });
});
