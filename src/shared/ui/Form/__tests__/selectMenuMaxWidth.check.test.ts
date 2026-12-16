import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { REPO_ROOT } from "@/__tests__/walk";
import { VIEWPORT_MARGIN } from "@/shared/lib/popoverPlacement";

/** ルートの文字の大きさ（`src/app/styles/global.scss` の `html { font-size: 62.5% }`） */
const PX_PER_REM = 10;

test("選択の欄の一覧の最大の幅は、画面の左右に置き方の余白を残す", () => {
  const scss = readFileSync(join(REPO_ROOT, "src/shared/ui/Form/Select.scss"), "utf8");
  const match = scss.match(/max-width: min\(\s*[\d.]+rem,\s*calc\(100vw - ([\d.]+)rem\)\s*\)/);

  expect(
    match,
    "`.form__select-menu` の `max-width` が `min(Nrem, calc(100vw - Mrem))` の形でない",
  ).not.toBeNull();
  expect(
    Number(match?.[1]) * PX_PER_REM,
    "一覧は画面の左右から `VIEWPORT_MARGIN` の内側に置く。最大の幅がその2つ分より広いと、右の余白を食う",
  ).toBe(VIEWPORT_MARGIN * 2);
});
