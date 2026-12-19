import { describe, expect, test } from "vitest";
import { rovingIndexAfter } from "@/shared/lib/rovingFocus";

const key = (k: string, mods: Partial<KeyboardEvent> = {}) =>
  ({ key: k, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...mods }) as const;

const ALL = [true, true, true];

describe("rovingIndexAfter", () => {
  test.each([
    ["→ で次", "ArrowRight", 0, 1],
    ["← で前", "ArrowLeft", 2, 1],
    ["→ は最後から最初へ回る", "ArrowRight", 2, 0],
    ["← は最初から最後へ回る", "ArrowLeft", 0, 2],
  ])("タブ: %s", (_, k, current, expected) => {
    expect(rovingIndexAfter(key(k), current, ALL, "tab")).toBe(expected);
  });

  test.each([
    ["↓ で次", "ArrowDown", 0, 1],
    ["↑ で前", "ArrowUp", 1, 0],
    ["↓ は最後から最初へ回る", "ArrowDown", 2, 0],
    ["→ で次", "ArrowRight", 1, 2],
  ])("択一: %s", (_, k, current, expected) => {
    expect(rovingIndexAfter(key(k), current, ALL, "radio")).toBe(expected);
  });

  // ↓ ↑ をタブの並びが取ると、外で聞く部品（課題局面の一覧の ↑ ↓）が黙る
  test.each(["ArrowDown", "ArrowUp", "Home", "End", "Enter"])("タブは %s を受けない", (k) => {
    expect(rovingIndexAfter(key(k), 0, ALL, "tab")).toBeNull();
  });

  test.each(["altKey", "ctrlKey", "metaKey", "shiftKey"] as const)(
    "%s を足した矢印は受けない",
    (modifier) => {
      expect(rovingIndexAfter(key("ArrowRight", { [modifier]: true }), 0, ALL, "tab")).toBeNull();
      expect(rovingIndexAfter(key("ArrowDown", { [modifier]: true }), 0, ALL, "radio")).toBeNull();
    },
  );

  test("押せない項目を飛ばす", () => {
    expect(rovingIndexAfter(key("ArrowRight"), 0, [true, false, true], "radio")).toBe(2);
    expect(rovingIndexAfter(key("ArrowLeft"), 0, [true, true, false], "tab")).toBe(1);
  });

  test("移る先が無ければ受けない", () => {
    expect(rovingIndexAfter(key("ArrowRight"), 1, [false, true], "radio")).toBeNull();
    expect(rovingIndexAfter(key("ArrowRight"), 0, [true], "tab")).toBeNull();
  });

  test("フォーカスが項目に無ければ受けない", () => {
    expect(rovingIndexAfter(key("ArrowRight"), -1, ALL, "tab")).toBeNull();
  });
});
