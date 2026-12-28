import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { describe, expect, it } from "vitest";
import { SRC, tsFiles } from "@/__tests__/walk";

const LISTENS_MOUSEDOWN = /\b(document|window)\s*\.\s*addEventListener\(\s*["'`]mousedown["'`]/;

describe("document の mousedown", () => {
  it("document と window で mousedown を聞く所が無い", () => {
    const files = tsFiles(SRC, { includeTests: false });
    expect(files.length).toBeGreaterThan(100);

    const offenders = files
      .filter((file) => LISTENS_MOUSEDOWN.test(readFileSync(file, "utf8")))
      .map((file) => relative(SRC, file));

    expect(offenders, "外の押下は pointerdown で聞くこと").toEqual([]);
  });
});
