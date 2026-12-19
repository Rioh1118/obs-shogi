import { describe, expect, test } from "vitest";
import { keySequenceId, parseKeySequence } from "@/entities/keybinding/lib/keySequence";
import { keySequenceText } from "@/entities/keybinding/lib/keyText";
import type { Platform } from "@/shared/lib/platform";

/** 仕様の「ファイルに書く形」の「アプリが新しく書く件」 */

const PLATFORMS: Platform[] = ["macos", "windows", "linux"];

function written(text: string, platform: Platform): string {
  const sequence = parseKeySequence(text, platform);
  if (!sequence) throw new Error(`読めない: ${text}`);
  return keySequenceText(sequence, platform);
}

describe("キーをファイルの形にする", () => {
  test("主な修飾は mod と書き、修飾を mod ctrl alt shift meta の順に並べ、小文字にする", () => {
    expect(written("META+SHIFT+N", "macos")).toBe("mod+shift+n");
    expect(written("shift+ctrl+alt+meta+n", "macos")).toBe("mod+ctrl+alt+shift+n");
    expect(written("Ctrl+Shift+F", "windows")).toBe("mod+shift+f");
    expect(written("alt+ctrl+left", "linux")).toBe("mod+alt+left");
  });

  test("名前のあるキー、記号、数字、F キー、名前の無いキー", () => {
    expect(written("space f f", "macos")).toBe("space f f");
    expect(written("mod+,", "macos")).toBe("mod+,");
    expect(written("mod+shift+/", "windows")).toBe("mod+shift+/");
    expect(written("PageDown", "linux")).toBe("pagedown");
    expect(written("f12", "macos")).toBe("f12");
    expect(written("mod+1", "macos")).toBe("mod+1");
    expect(written("[IntlRo]", "macos")).toBe("[IntlRo]");
    expect(written("mod+[", "macos")).toBe("mod+[");
  });

  test("2回押しは mod を使わない（Windows で記録した Ctrl の2回押しも ctrl ctrl）", () => {
    expect(written("ctrl ctrl", "windows")).toBe("ctrl ctrl");
    expect(written("alt alt", "macos")).toBe("alt alt");
    expect(written("shift shift", "linux")).toBe("shift shift");
  });

  test.each(PLATFORMS)("%s: 書いた形を読むと、同じキーに戻る", (platform) => {
    const texts = [
      "enter",
      "escape",
      "tab",
      "backspace",
      "delete",
      "insert",
      "up down",
      "left right home",
      "end",
      "pageup",
      "f1",
      "mod+;",
      "alt+'",
      "ctrl+\\",
      "shift+-",
      "mod+=",
      "`",
      "mod+]",
      "mod+.",
      "[Numpad1]",
      "ctrl+shift+alt+z",
    ];
    for (const text of texts) {
      const sequence = parseKeySequence(text, platform);
      if (!sequence) throw new Error(text);
      const again = parseKeySequence(keySequenceText(sequence, platform), platform);
      expect(again && keySequenceId(again), text).toBe(keySequenceId(sequence));
    }
  });
});
