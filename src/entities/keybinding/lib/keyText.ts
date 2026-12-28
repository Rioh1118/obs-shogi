import type { KeySequence, KeyStroke } from "@/entities/keybinding/lib/keySequence";
import type { Platform } from "@/shared/lib/platform";

const NAMED_TEXT: Record<string, string> = {
  Enter: "enter",
  Escape: "escape",
  Tab: "tab",
  Backspace: "backspace",
  Delete: "delete",
  Insert: "insert",
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Home: "home",
  End: "end",
  PageUp: "pageup",
  PageDown: "pagedown",
};

const SYMBOL_TEXT: Record<string, string> = {
  Comma: ",",
  Period: ".",
  Slash: "/",
  Semicolon: ";",
  Quote: "'",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
};

function pressedText({ pressed }: KeyStroke): string {
  if (pressed.by === "key") {
    if (/^F([1-9]|1[0-2])$/.test(pressed.key)) return pressed.key.toLowerCase();
    const named = NAMED_TEXT[pressed.key];
    if (!named) throw new Error(`名前のあるキー「${pressed.key}」の書き方が無い`);
    return named;
  }
  const { code } = pressed;
  if (code === "Space") return "space";
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) return letter[1].toLowerCase();
  const digit = /^Digit([0-9])$/.exec(code);
  if (digit) return digit[1];
  return SYMBOL_TEXT[code] ?? `[${code}]`;
}

function strokeText(stroke: KeyStroke, platform: Platform): string {
  const { ctrl, alt, shift, meta } = stroke.modifiers;
  const mod = platform === "macos" ? meta : ctrl;
  const held = [
    mod && "mod",
    platform === "macos" && ctrl && "ctrl",
    alt && "alt",
    shift && "shift",
    platform !== "macos" && meta && "meta",
  ].filter((name): name is string => name !== false);
  return [...held, pressedText(stroke)].join("+");
}

export function keySequenceText(sequence: KeySequence, platform: Platform): string {
  if (sequence.kind === "double") return `${sequence.modifier} ${sequence.modifier}`;
  return sequence.strokes.map((stroke) => strokeText(stroke, platform)).join(" ");
}
