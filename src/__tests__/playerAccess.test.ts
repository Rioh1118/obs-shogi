import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";
import { codeOf } from "@/__tests__/sourceText";

const GUARDED = /new KifuPlayer\(|\.goto\(|\.getTesuuPointer\(|\.getForkPointers\(/;

const OWNER = "src/entities/kifu/lib/";

describe("KifuPlayer に触る場所", () => {
  const offenders = tsFiles(SRC, { includeTests: false })
    .map((path) => ({ path, rel: relative(REPO_ROOT, path) }))
    .filter(({ rel }) => !rel.startsWith(OWNER))
    .filter(({ path }) => GUARDED.test(codeOf(readFileSync(path, "utf8"))))
    .map(({ rel }) => rel)
    .sort();

  test("持ち主の側では実際に呼んでいる", () => {
    const owners = tsFiles(SRC, { includeTests: false })
      .filter((path) => relative(REPO_ROOT, path).startsWith(OWNER))
      .filter((path) => GUARDED.test(codeOf(readFileSync(path, "utf8"))));

    expect(owners.length).toBeGreaterThan(0);
  });

  test("entities/kifu/lib の外から呼んでいない", () => {
    expect(offenders).toEqual([]);
  });
});
