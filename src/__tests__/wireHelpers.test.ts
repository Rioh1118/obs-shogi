import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
import { SRC, tsFiles } from "@/__tests__/walk";

const OWN_READERS = /function (rustVariants|wireName|rustEnumVariants|camelWire)\s*\(/;

describe("Rust の宣言を読む道具", () => {
  it("rustEnum.ts の外で定義しない", () => {
    const files = tsFiles(join(SRC, "__tests__"));
    const users = files.filter((f) =>
      readFileSync(f, "utf8").includes('from "@/__tests__/rustEnum"'),
    );
    expect(users.length, "rustEnum を使う検査を拾えていない").toBeGreaterThanOrEqual(3);

    const offenders = files
      .filter((f) => basename(f) !== "rustEnum.ts" && basename(f) !== "wireHelpers.test.ts")
      .filter((f) => OWN_READERS.test(readFileSync(f, "utf8")))
      .map((f) => basename(f));
    expect(offenders, "Rust の宣言の読み方を自前で書いている。rustEnum.ts を使うこと").toEqual([]);
  });
});
