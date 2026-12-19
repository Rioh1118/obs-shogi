import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "@/__tests__/walk";

/**
 * `ci.yml` の `ci-passed` が、ほかの全ジョブの結果を待つこと。
 *
 * main の必須のチェックは `ci-passed`（表示名 `CI passed`）1つにすれば足りる形にしてある。
 * 必須にした後は、待たないジョブは落ちてもマージを止めない。
 */

const CI = join(REPO_ROOT, ".github", "workflows", "ci.yml");
const GATE = "ci-passed";

function jobs(): Map<string, string> {
  const ci = readFileSync(CI, "utf8");
  const body = /^jobs:\n([\s\S]*)$/m.exec(ci);
  expect(body, "ci.yml に jobs が無い").not.toBeNull();
  const found = new Map<string, string>();
  const heads = [...body![1].matchAll(/^ {2}([\w-]+):[ \t]*(?:#.*)?\n/gm)];
  heads.forEach((head, i) => {
    const end = i + 1 < heads.length ? heads[i + 1].index : body![1].length;
    found.set(head[1], body![1].slice(head.index, end));
  });
  return found;
}

function needsOf(job: string): string[] {
  const list = /^ {4}needs:\s*\[([^\]]*)\]/m.exec(job);
  expect(list, `${GATE} の needs が [a, b] の形で書かれていない`).not.toBeNull();
  return list![1]
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
}

describe("CI passed がほかの全ジョブを待つ", () => {
  it("ジョブを拾えている", () => {
    expect(jobs().size).toBeGreaterThan(2);
  });

  it(`${GATE} はほかの全ジョブを needs に持つ`, () => {
    const all = jobs();
    const gate = all.get(GATE);
    expect(gate, `ci.yml に ${GATE} のジョブが無い`).toBeDefined();

    const waited = new Set(needsOf(gate!));
    const others = [...all.keys()].filter((name) => name !== GATE);
    expect(
      others.filter((name) => !waited.has(name)),
      `ジョブを足したら ${GATE} の needs にも足すこと。足さないと、落ちてもマージを止めない`,
    ).toEqual([]);
  });

  it(`${GATE} は前のジョブが落ちても走る`, () => {
    expect(jobs().get(GATE), "if: always() が無いと skipped になり、必須を満たしてしまう").toMatch(
      /^ {4}if:\s*always\(\)\s*$/m,
    );
  });
});
