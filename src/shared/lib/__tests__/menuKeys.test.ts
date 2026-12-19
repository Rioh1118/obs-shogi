import { describe, expect, test } from "vitest";
import { menuItemIndexAfter, opensRowMenu } from "@/shared/lib/menuKeys";

const key = (k: string, mods: Partial<KeyboardEvent> = {}) =>
  ({ key: k, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...mods }) as const;

describe("opensRowMenu", () => {
  test.each([
    ["Shift+F10", key("F10", { shiftKey: true }), true],
    ["メニューキー", key("ContextMenu"), true],
    ["F10 だけ", key("F10"), false],
    ["Ctrl+Shift+F10", key("F10", { shiftKey: true, ctrlKey: true }), false],
    ["⌘+メニューキー", key("ContextMenu", { metaKey: true }), false],
    ["Enter", key("Enter"), false],
  ])("%s → %s", (_, e, expected) => {
    expect(opensRowMenu(e)).toBe(expected);
  });
});

describe("menuItemIndexAfter", () => {
  test.each([
    ["↓ で次", "ArrowDown", 0, 1],
    ["↓ は最後から最初へ回る", "ArrowDown", 2, 0],
    ["↑ で前", "ArrowUp", 2, 1],
    ["↑ は最初から最後へ回る", "ArrowUp", 0, 2],
    ["項目の外から ↓ は最初", "ArrowDown", -1, 0],
    ["項目の外から ↑ は最後", "ArrowUp", -1, 2],
    ["Home は最初", "Home", 1, 0],
    ["End は最後", "End", 1, 2],
  ])("%s", (_, k, current, expected) => {
    expect(menuItemIndexAfter(key(k), current, 3)).toBe(expected);
  });

  test("動くキーでなければ null", () => {
    expect(menuItemIndexAfter(key("a"), 0, 3)).toBeNull();
  });

  test("修飾キーを押していれば null（⌥↓ などはレジストリの割り当て）", () => {
    expect(menuItemIndexAfter(key("ArrowDown", { altKey: true }), 0, 3)).toBeNull();
  });

  test("項目が無ければ null", () => {
    expect(menuItemIndexAfter(key("ArrowDown"), -1, 0)).toBeNull();
  });
});
