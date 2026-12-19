import { describe, expect, test } from "vitest";
import { keyLabel } from "@/entities/keybinding/lib/keyLabel";
import { parseKeySequence } from "@/entities/keybinding/lib/keySequence";
import type { Platform } from "@/shared/lib/platform";

/** キーを画面に出す形（仕様の「画面に出す形」と「照合」の表示の箇条） */

const label = (text: string, platform: Platform = "macos") =>
  keyLabel(parseKeySequence(text, platform)!, platform);

describe("macOS", () => {
  test.each([
    ["mod+,", "⌘,"],
    ["mod+ctrl+s", "⌃⌘S"],
    ["ctrl+alt+shift+mod+a", "⌃⌥⇧⌘A"],
    ["ctrl+n", "⌃N"],
    ["left", "←"],
    ["escape", "Esc"],
    ["pagedown", "PageDown"],
    ["f1", "F1"],
    ["[IntlRo]", "IntlRo"],
    ["[Numpad1]", "Numpad1"],
    ["7", "7"],
  ])("%s は %s", (text, shown) => {
    expect(label(text)).toBe(shown);
  });

  test("Shift と記号の組は Shift を押したときの記号で出し、⇧ を付けない", () => {
    expect(label("mod+shift+/")).toBe("⌘?");
    expect(label("mod+shift+f")).toBe("⇧⌘F");
  });

  test("続けて打つキーは空白で区切る。2回押しは Control と Option の名前", () => {
    expect(label("space f f")).toBe("Space F F");
    expect(label("mod+k mod+s")).toBe("⌘K ⌘S");
    expect(label("shift shift")).toBe("Shift Shift");
    expect(label("ctrl ctrl")).toBe("Control Control");
    expect(label("alt alt")).toBe("Option Option");
  });
});

describe("Windows と Linux", () => {
  test.each([
    ["mod+,", "Ctrl+,"],
    ["mod+shift+f", "Ctrl+Shift+F"],
    ["ctrl+alt+shift+a", "Ctrl+Alt+Shift+A"],
    ["f1", "F1"],
  ])("%s は %s", (text, shown) => {
    expect(label(text, "windows")).toBe(shown);
  });

  test("Shift と記号の組は Shift を残し、記号は Shift を押したときのもの", () => {
    expect(label("mod+shift+/", "linux")).toBe("Ctrl+Shift+?");
  });

  test("2回押しは Ctrl と Alt の名前。Windows キーは Win、Super キーは Super", () => {
    expect(label("ctrl ctrl", "windows")).toBe("Ctrl Ctrl");
    expect(label("alt alt", "linux")).toBe("Alt Alt");
    expect(label("meta+e", "windows")).toBe("Win+E");
    expect(label("meta+e", "linux")).toBe("Super+E");
  });
});
