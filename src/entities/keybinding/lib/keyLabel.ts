import type {
  DoubleModifier,
  KeySequence,
  KeyStroke,
  PressedKey,
} from "@/entities/keybinding/lib/keySequence";
import type { Platform } from "@/shared/lib/platform";

/**
 * キーを画面に出す形にする。正本は `docs/spec/features/keybindings.md` の「画面に出す形」と「照合」。
 *
 * macOS は ⌃ ⌥ ⇧ ⌘ の順に記号で前に付け（⌃⌘S）、Windows と Linux は Ctrl Alt Shift の順に `+` でつなぐ（Ctrl+,）。
 * 続けて打つキーは空白で区切る（Space F F）
 */

const NAMED_LABELS: Record<string, string> = {
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
  Escape: "Esc",
};

/** US 配列の記号の位置と、その記号。Shift を足したときの記号 */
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

/** Windows と Linux で、⌘ の位置のキー（割り当てられないが、ファイルの件の知らせで名前を出す） */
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
  // Space と、名前の無いキー（IntlRo、Numpad1、F13）は `code` の値のまま
  return code;
}

/** 1打を出す形にする */
export function keyStrokeLabel({ modifiers, pressed }: KeyStroke, platform: Platform): string {
  // Shift と記号の組は、Shift を押したときの記号で出す（⌘?。macOS は ⇧ を付けない）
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

/** キーを出す形にする。続けて打つキーは打鍵ごとに空白で区切る */
export function keyLabel(sequence: KeySequence, platform: Platform): string {
  if (sequence.kind === "double") return DOUBLE_LABELS[platform][sequence.modifier];
  return sequence.strokes.map((stroke) => keyStrokeLabel(stroke, platform)).join(" ");
}
