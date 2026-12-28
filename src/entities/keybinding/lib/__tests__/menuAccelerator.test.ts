import { describe, expect, test } from "vitest";
import { parseKeySequence } from "@/entities/keybinding/lib/keySequence";
import { menuAcceleratorOf } from "@/entities/keybinding/lib/menuAccelerator";

const keys = (...texts: string[]) => texts.map((text) => parseKeySequence(text, "macos")!);

describe("出すキー", () => {
  test.each([
    [["mod+,"], "Command+Comma"],
    [["mod+ctrl+s"], "Control+Command+KeyS"],
    [["mod+shift+z"], "Shift+Command+KeyZ"],
    [["mod+alt+left"], "Alt+Command+ArrowLeft"],
    [["mod+f1"], "Command+F1"],
  ])("%s は %s", (texts, accelerator) => {
    expect(menuAcceleratorOf(keys(...texts))).toBe(accelerator);
  });

  test("並びを前から見て、出せる最初の1つ。既定の「棋譜を開く…」は2つ目の ⌘O", () => {
    expect(menuAcceleratorOf(keys("shift shift", "mod+o"))).toBe("Command+KeyO");
  });
});

describe("出さないキー", () => {
  test.each([
    ["Shift と記号の組（⌘?）", ["mod+shift+/"]],
    ["⌘ を含まない", ["ctrl+n", "f1", "left"]],
    ["修飾キーの2回押し", ["shift shift"]],
    ["続けて打つキー（⌘K ⌘S）", ["mod+k mod+s"]],
    ["キーが無い", []],
  ])("%s", (_, texts) => {
    expect(menuAcceleratorOf(keys(...texts))).toBeNull();
  });
});
