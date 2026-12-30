import { expect, test } from "vitest";
import { workspacePathLabel } from "@/shared/lib/path";

test("ルートからのパスにする", () => {
  expect(workspacePathLabel("/ws/対局/a.kif", "/ws")).toBe("/対局/a.kif");
  expect(workspacePathLabel("/ws/対局/a.kif", "/ws/")).toBe("/対局/a.kif");
  expect(workspacePathLabel("C:\\ws\\対局\\a.kif", "C:\\ws")).toBe("/対局/a.kif");
});

test("ルートの外か、ルートを読んでいなければ絶対パスのまま", () => {
  expect(workspacePathLabel("/other/a.kif", "/ws")).toBe("/other/a.kif");
  expect(workspacePathLabel("/wsx/a.kif", "/ws")).toBe("/wsx/a.kif");
  expect(workspacePathLabel("/ws/a.kif", null)).toBe("/ws/a.kif");
});

test("ルートそのものは / にする", () => {
  expect(workspacePathLabel("/ws", "/ws")).toBe("/");
  expect(workspacePathLabel("/ws", "/ws/")).toBe("/");
  expect(workspacePathLabel("C:\\ws", "C:\\ws")).toBe("/");
});
