import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { SRC } from "@/__tests__/walk";

describe("main.tsx", () => {
  test("React の木を作る前に、既定のメニューを止める", () => {
    const main = readFileSync(join(SRC, "main.tsx"), "utf8");
    const blockAt = main.indexOf("blockDefaultContextMenu(window)");

    expect(blockAt).toBeGreaterThan(-1);
    expect(blockAt).toBeLessThan(main.indexOf("createRoot("));
  });
});
