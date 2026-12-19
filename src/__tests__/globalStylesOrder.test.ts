import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const APP = join(import.meta.dirname, "..", "app", "App.tsx");

test("全体の CSS は、部品より前に読む", () => {
  const specifiers = [
    ...readFileSync(APP, "utf8").matchAll(/^import\s[^;]*?["']([^"']+)["'];/gms),
  ].map((match) => match[1]);
  const firstModule = specifiers.findIndex(
    (specifier) => !specifier.endsWith(".scss") && specifier !== "react-router",
  );
  const globalStyles = specifiers.findIndex((specifier) =>
    specifier.endsWith("/styles/global.scss"),
  );
  const appStyles = specifiers.findIndex((specifier) => specifier.endsWith("/App.scss"));

  expect(globalStyles, "`styles/global.scss` を App.tsx が読んでいない").toBeGreaterThanOrEqual(0);
  expect(
    [globalStyles < appStyles, appStyles < firstModule],
    "出力の CSS は import の順に並ぶ。リセットと基準文字サイズ（global.scss）→ App.scss → 部品の順で読まないと、部品の規則がリセットに上書きされる",
  ).toEqual([true, true]);
});
