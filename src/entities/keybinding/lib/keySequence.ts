/**
 * キーの書き方と照合。ファイルに書く形の文字列（`mod+enter`、`shift shift`）を読み、押したキーと比べる。
 *
 * 書き方の正本は `docs/spec/features/keybindings.md` の「キーの書き方」。
 */

/** キーを読む OS。`mod` の意味と既定の割り当てが分かれる */
export type Platform = "macos" | "windows" | "linux";

const MODIFIER_NAMES = ["ctrl", "alt", "shift", "meta"] as const;

type Modifiers = Record<(typeof MODIFIER_NAMES)[number], boolean>;

/**
 * 押すキーの見分け方。名前のあるキーは `key`、文字・数字・記号と名前の無いキーは押した位置（`code`）で見る。
 * macOS の ⌥ と Shift は `key` を別の文字に変えるので、文字を `key` で見ると同じ割り当てが押し方で外れる
 * （`research/file-search/web-standards.md` の W5）
 */
export type PressedKey = { by: "key"; key: string } | { by: "code"; code: string };

/** 修飾キーと1つのキーの、1打 */
export type KeyStroke = { modifiers: Modifiers; pressed: PressedKey };

/** 2回押しを書ける修飾キー。⌘ は macOS が Siri に使うので書けない */
export type DoubleModifier = "shift" | "ctrl" | "alt";

/** キー。1打か、修飾キーの2回押し */
export type KeySequence =
  { kind: "stroke"; stroke: KeyStroke } | { kind: "double"; modifier: DoubleModifier };

const NAMED_KEYS: Record<string, PressedKey> = {
  enter: { by: "key", key: "Enter" },
  escape: { by: "key", key: "Escape" },
  tab: { by: "key", key: "Tab" },
  space: { by: "code", code: "Space" },
  backspace: { by: "key", key: "Backspace" },
  delete: { by: "key", key: "Delete" },
  insert: { by: "key", key: "Insert" },
  up: { by: "key", key: "ArrowUp" },
  down: { by: "key", key: "ArrowDown" },
  left: { by: "key", key: "ArrowLeft" },
  right: { by: "key", key: "ArrowRight" },
  home: { by: "key", key: "Home" },
  end: { by: "key", key: "End" },
  pageup: { by: "key", key: "PageUp" },
  pagedown: { by: "key", key: "PageDown" },
};

/** US 配列の記号と、その位置の `code` */
const SYMBOL_CODES: Record<string, string> = {
  ",": "Comma",
  ".": "Period",
  "/": "Slash",
  ";": "Semicolon",
  "'": "Quote",
  "[": "BracketLeft",
  "]": "BracketRight",
  "\\": "Backslash",
  "-": "Minus",
  "=": "Equal",
  "`": "Backquote",
};

/** 記号のキーか（US 配列の記号の位置）。Shift と記号の組は、macOS のメニューの項目では動かない（V2-15） */
export function isSymbolKey(pressed: PressedKey): boolean {
  return pressed.by === "code" && Object.values(SYMBOL_CODES).includes(pressed.code);
}

const DOUBLES: Record<string, DoubleModifier> = {
  "shift shift": "shift",
  "ctrl ctrl": "ctrl",
  "alt alt": "alt",
};

const NO_MODIFIERS: Modifiers = { ctrl: false, alt: false, shift: false, meta: false };

function pressedKeyOf(token: string): PressedKey | null {
  const code = /^\[(.+)\]$/.exec(token);
  if (code) return { by: "code", code: code[1] };

  const lower = token.toLowerCase();
  if (/^[a-z]$/.test(lower)) return { by: "code", code: `Key${lower.toUpperCase()}` };
  if (/^[0-9]$/.test(lower)) return { by: "code", code: `Digit${lower}` };
  if (/^f([1-9]|1[0-2])$/.test(lower)) return { by: "key", key: lower.toUpperCase() };
  if (lower in SYMBOL_CODES) return { by: "code", code: SYMBOL_CODES[lower] };
  return NAMED_KEYS[lower] ?? null;
}

function withModifier(modifiers: Modifiers, token: string, platform: Platform): Modifiers | null {
  switch (token.toLowerCase()) {
    case "mod":
      return platform === "macos" ? { ...modifiers, meta: true } : { ...modifiers, ctrl: true };
    case "meta":
      return platform === "macos" ? { ...modifiers, meta: true } : null;
    case "ctrl":
      return { ...modifiers, ctrl: true };
    case "alt":
      return { ...modifiers, alt: true };
    case "shift":
      return { ...modifiers, shift: true };
    default:
      return null;
  }
}

/**
 * ファイルに書く形のキーを、その OS のキーとして読む。読めない書き方と、その OS で割り当てられない修飾キーは `null`。
 *
 * 続けて打つキー（`space f f`）はまだ読まない。
 */
export function parseKeySequence(text: string, platform: Platform): KeySequence | null {
  const trimmed = text.trim();
  const double = DOUBLES[trimmed.toLowerCase()];
  if (double) return { kind: "double", modifier: double };
  if (/\s/.test(trimmed)) return null;

  const tokens = trimmed.split("+");
  const last = tokens.pop();
  if (!last) return null;

  let modifiers: Modifiers | null = NO_MODIFIERS;
  for (const token of tokens) {
    modifiers = withModifier(modifiers, token, platform);
    if (!modifiers) return null;
  }
  const pressed = pressedKeyOf(last);
  return pressed ? { kind: "stroke", stroke: { modifiers, pressed } } : null;
}

/** 押したキーがこの1打か。修飾キーは Shift も含めて完全に一致したときだけ合う */
export function strokeMatches(stroke: KeyStroke, event: KeyboardEvent): boolean {
  const { modifiers, pressed } = stroke;
  if (
    event.ctrlKey !== modifiers.ctrl ||
    event.altKey !== modifiers.alt ||
    event.shiftKey !== modifiers.shift ||
    event.metaKey !== modifiers.meta
  ) {
    return false;
  }
  return pressed.by === "key" ? event.key === pressed.key : event.code === pressed.code;
}

/** キーを1つの文字列にする。同じキーなら同じ文字列になる。既定の割り当てどうしの重なりを見る */
export function keySequenceId(sequence: KeySequence): string {
  if (sequence.kind === "double") return `double:${sequence.modifier}`;
  const { modifiers, pressed } = sequence.stroke;
  const held = MODIFIER_NAMES.filter((m) => modifiers[m]);
  const key = pressed.by === "key" ? `key:${pressed.key}` : `code:${pressed.code}`;
  return `stroke:${held.join("+")}:${key}`;
}
