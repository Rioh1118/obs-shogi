import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { SRC } from "@/__tests__/walk";

/**
 * WebView の既定の右クリックのメニューを止める呼び出し（`src/app/defaultContextMenu.ts`）が、入口に残っているか。
 *
 * 止める関数そのものは `src/app/__tests__/defaultContextMenu.test.ts` が見る。呼ばれなくなっても
 * そちらは通るので、呼ぶ側をここで見る。React の木を作る前に張るのは、木が落ちた画面
 * （`RootErrorFallback`）でも止めるため
 */
describe("main.tsx", () => {
  test("React の木を作る前に、既定のメニューを止める", () => {
    const main = readFileSync(join(SRC, "main.tsx"), "utf8");
    const blockAt = main.indexOf("blockDefaultContextMenu(window)");

    expect(blockAt).toBeGreaterThan(-1);
    expect(blockAt).toBeLessThan(main.indexOf("createRoot("));
  });
});
