import { expect, test } from "vitest";
import { recordPathLabel } from "@/widgets/play-view/lib/recordPath";

test("ルートからのパスにする", () => {
  expect(recordPathLabel("/ws/対局/a.kif", "/ws")).toBe("/対局/a.kif");
  expect(recordPathLabel("/ws/対局/a.kif", "/ws/")).toBe("/対局/a.kif");
  expect(recordPathLabel("C:\\ws\\対局\\a.kif", "C:\\ws")).toBe("/対局/a.kif");
});

test("ルートの外か、ルートを読んでいなければ絶対パスのまま", () => {
  expect(recordPathLabel("/other/a.kif", "/ws")).toBe("/other/a.kif");
  expect(recordPathLabel("/wsx/a.kif", "/ws")).toBe("/wsx/a.kif");
  expect(recordPathLabel("/ws/a.kif", null)).toBe("/ws/a.kif");
});
