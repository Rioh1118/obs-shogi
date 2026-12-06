// @vitest-environment happy-dom
import { describe, expect, test } from "vitest";
import { keySequenceId, parseKeySequence, strokeMatches, type KeyStroke } from "../keySequence";

function stroke(text: string, platform: "macos" | "windows" = "macos"): KeyStroke {
  const sequence = parseKeySequence(text, platform);
  if (sequence?.kind !== "stroke") throw new Error(`${text} は1打でない`);
  return sequence.stroke;
}

function keydown(init: KeyboardEventInit): KeyboardEvent {
  return new KeyboardEvent("keydown", init);
}

describe("照合", () => {
  test("文字は押した位置で見る。⌥ や Shift で `key` が変わっても合う", () => {
    expect(strokeMatches(stroke("alt+l"), keydown({ key: "¬", code: "KeyL", altKey: true }))).toBe(
      true,
    );
    expect(strokeMatches(stroke("l"), keydown({ key: "l", code: "KeyK" }))).toBe(false);
  });

  test("名前のあるキーは `key` で見る。テンキーの Enter も Enter", () => {
    expect(strokeMatches(stroke("enter"), keydown({ key: "Enter", code: "NumpadEnter" }))).toBe(
      true,
    );
    expect(strokeMatches(stroke("left"), keydown({ key: "ArrowLeft", code: "Numpad4" }))).toBe(
      true,
    );
  });

  test("Space は位置で見る", () => {
    expect(strokeMatches(stroke("space"), keydown({ key: " ", code: "Space" }))).toBe(true);
  });

  test("修飾キーは Shift も含めて完全に一致したときだけ合う", () => {
    expect(strokeMatches(stroke("s"), keydown({ key: "s", code: "KeyS", metaKey: true }))).toBe(
      false,
    );
    expect(strokeMatches(stroke("l"), keydown({ key: "L", code: "KeyL", shiftKey: true }))).toBe(
      false,
    );
    expect(strokeMatches(stroke("left"), keydown({ key: "ArrowLeft", altKey: true }))).toBe(false);
  });

  test("`mod` は macOS で ⌘、ほかで Ctrl", () => {
    const enter = { key: "Enter", code: "Enter" };
    expect(strokeMatches(stroke("mod+enter"), keydown({ ...enter, metaKey: true }))).toBe(true);
    expect(strokeMatches(stroke("mod+enter"), keydown({ ...enter, ctrlKey: true }))).toBe(false);
    expect(
      strokeMatches(stroke("mod+enter", "windows"), keydown({ ...enter, ctrlKey: true })),
    ).toBe(true);
  });
});

describe("ファイルに書く形を読む", () => {
  test("記号は US 配列の位置、`[code]` は `code` そのもの", () => {
    expect(
      strokeMatches(stroke("mod+,"), keydown({ key: ",", code: "Comma", metaKey: true })),
    ).toBe(true);
    expect(strokeMatches(stroke("[IntlRo]"), keydown({ key: "_", code: "IntlRo" }))).toBe(true);
    expect(strokeMatches(stroke("f1"), keydown({ key: "F1", code: "F1" }))).toBe(true);
  });

  test("大文字と小文字を区別せず、同じ修飾の2度書きは1つとして読む", () => {
    const id = (text: string) => keySequenceId(parseKeySequence(text, "macos")!);
    expect(id("Mod+Enter")).toBe(id("mod+enter"));
    expect(id("mod+meta+n")).toBe(id("mod+n"));
  });

  test("2回押しは Shift・Ctrl・Alt だけ", () => {
    expect(parseKeySequence("shift shift", "macos")).toEqual({ kind: "double", modifier: "shift" });
    expect(parseKeySequence("ctrl ctrl", "linux")).toEqual({ kind: "double", modifier: "ctrl" });
    expect(parseKeySequence("mod mod", "macos")).toBeNull();
  });

  test("読めないものは null", () => {
    expect(parseKeySequence("spcae", "macos")).toBeNull();
    expect(parseKeySequence("hyper+a", "macos")).toBeNull();
    expect(parseKeySequence("meta+a", "windows")).toBeNull();
    expect(parseKeySequence("", "macos")).toBeNull();
  });
});
