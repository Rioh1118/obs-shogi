import type {
  DoubleModifier,
  KeySequence,
  KeyStroke,
  PressedKey,
} from "@/entities/keybinding/lib/keySequence";
import type { Platform } from "@/shared/lib/platform";

const NAMED_LABELS: Record<string, string> = {
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
  Escape: "Esc",
};

const SYMBOLS: Record<string, [plain: string, shifted: string]> = {
  Comma: [",", "<"],
  Period: [".", ">"],
  Slash: ["/", "?"],
  Semicolon: [";", ":"],
  Quote: ["'", '"'],
  BracketLeft: ["[", "{"],
  BracketRight: ["]", "}"],
  Backslash: ["\\", "|"],
  Minus: ["-", "_"],
  Equal: ["=", "+"],
  Backquote: ["`", "~"],
};

const DOUBLE_LABELS: Record<Platform, Record<DoubleModifier, string>> = {
  macos: { shift: "Shift Shift", ctrl: "Control Control", alt: "Option Option" },
  windows: { shift: "Shift Shift", ctrl: "Ctrl Ctrl", alt: "Alt Alt" },
  linux: { shift: "Shift Shift", ctrl: "Ctrl Ctrl", alt: "Alt Alt" },
};

const META_LABEL: Record<Exclude<Platform, "macos">, string> = { windows: "Win", linux: "Super" };

function pressedLabel(pressed: PressedKey, shifted: boolean): string {
  if (pressed.by === "key") return NAMED_LABELS[pressed.key] ?? pressed.key;
  const { code } = pressed;
  const symbol = SYMBOLS[code];
  if (symbol) return shifted ? symbol[1] : symbol[0];
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) return letter[1];
  const digit = /^Digit([0-9])$/.exec(code);
  if (digit) return digit[1];
  return code;
}

export function keyStrokeLabel({ modifiers, pressed }: KeyStroke, platform: Platform): string {
  const shiftedSymbol = modifiers.shift && pressed.by === "code" && pressed.code in SYMBOLS;
  const key = pressedLabel(pressed, shiftedSymbol);
  if (platform === "macos") {
    const held = [
      modifiers.ctrl && "⌃",
      modifiers.alt && "⌥",
      modifiers.shift && !shiftedSymbol && "⇧",
      modifiers.meta && "⌘",
    ].filter((mark): mark is string => mark !== false);
    return [...held, key].join("");
  }
  const held = [
    modifiers.meta && META_LABEL[platform],
    modifiers.ctrl && "Ctrl",
    modifiers.alt && "Alt",
    modifiers.shift && "Shift",
  ].filter((name): name is string => name !== false);
  return [...held, key].join("+");
}

/**
 * キーを、OS ごとの画面の表示の形式にする。macOS では `⌃⌘S`、Windows と Linux では
 * `Ctrl+Shift+F` の形式である
 */
export function keyLabel(sequence: KeySequence, platform: Platform): string {
  if (sequence.kind === "double") return DOUBLE_LABELS[platform][sequence.modifier];
  return sequence.strokes.map((stroke) => keyStrokeLabel(stroke, platform)).join(" ");
}
