import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";

const RELATIVE_CALL =
  /\b(?:import|mock|doMock|unmock|importActual|importMock)(?:<[^>()]*>)?\(\s*["']\.{1,2}(?:\/[^"']*)?["']/g;

describe("モジュール指定子", () => {
  it("import() と vi.mock() でも相対パスで書かない", () => {
    const files = tsFiles(SRC);
    expect(files.length, "src/ の TS を拾えていない").toBeGreaterThan(500);

    const offenders = files.flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(RELATIVE_CALL)].map(
        (match) => `${relative(REPO_ROOT, file)}  ${match[0]}`,
      ),
    );
    expect(offenders).toEqual([]);
  });
});
