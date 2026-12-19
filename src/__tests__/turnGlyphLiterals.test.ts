import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { SRC, tsFiles } from "@/__tests__/walk";
import { codeOf } from "@/__tests__/sourceText";

/**
 * 先後の記号（☗ / ☖）の直書きを禁じる
 *
 * どちらがどちらの手番かは字面から読み取れず、直書きが散るほど取り違える。
 * 定義元（`DEFINITION`）の外にある記号の直書きを、文字列として拾う。
 */

/** 定義元。ここだけが記号のリテラルを持ってよい。 */
const DEFINITION = join("shared", "lib", "turn.ts");

describe("先後の記号の直書き", () => {
  it("shared/lib/turn.ts 以外に無い", () => {
    // テストは期待値として記号を書くので外す
    const scanned = tsFiles(SRC, { includeTests: false });
    expect(scanned.length, "走査できていない").toBeGreaterThan(100);

    const offenders = scanned
      .map((file) => relative(SRC, file))
      .filter((file) => file !== DEFINITION)
      .filter((file) => /[☗☖▲△]/.test(codeOf(readFileSync(join(SRC, file), "utf8"))));

    expect(
      offenders,
      ["先後の記号は @/shared/lib/turn の定数を使うこと。", ...offenders].join("\n"),
    ).toEqual([]);
  });
});
