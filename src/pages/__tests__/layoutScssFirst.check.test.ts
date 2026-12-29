import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { SRC } from "@/__tests__/walk";

const LAYOUTS = ["AppLayout", "Workspace"];

function firstInternalImport(source: string): string | undefined {
  return /^import (?:[^;]*? from )?"(@\/[^"]+)";/m.exec(source)?.[1];
}

describe("作業画面の配置の SCSS", () => {
  test.each(LAYOUTS)("%s は、自分の SCSS を他のモジュールより前に import する", (name) => {
    const source = readFileSync(join(SRC, "pages", `${name}.tsx`), "utf8");
    expect(
      firstInternalImport(source),
      "後に移動すると、`widgets` のスタイルを上書きする（CONTRIBUTING.md の「SCSS の規則」）",
    ).toBe(`@/pages/${name}.scss`);
  });
});
