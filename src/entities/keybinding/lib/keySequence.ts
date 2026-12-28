import type { Platform } from "@/shared/lib/platform";

const MODIFIER_NAMES = ["ctrl", "alt", "shift", "meta"] as const;

type Modifiers = Record<(typeof MODIFIER_NAMES)[number], boolean>;

/**
 * キーを照合する方法。`by` が `key` の場合は `KeyboardEvent.key`、`code` の場合は
 * `KeyboardEvent.code` と比較する。macOS では、Option キーと Shift キーが `KeyboardEvent.key` を
 * 別の文字に変えるので、文字、数字、記号のキーは `code` で照合する
 */
export type PressedKey = { by: "key"; key: string } | { by: "code"; code: string };

export type KeyStroke = { modifiers: Modifiers; pressed: PressedKey };

/** 2回押しを割り当てられる修飾キー。macOS は、Command キーの2回押しを Siri への入力に使用する */
export type DoubleModifier = "shift" | "ctrl" | "alt";

const MAX_STROKES = 3;

export type KeySequence =
  | { kind: "strokes"; strokes: readonly [KeyStroke, ...KeyStroke[]] }
  | { kind: "double"; modifier: DoubleModifier };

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
      return { ...modifiers, meta: true };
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

type KeySequenceProblem = { kind: "unknownName"; name: string } | { kind: "notTheGrammar" };

export type KeySequenceReading =
  { ok: true; sequence: KeySequence } | { ok: false; problem: KeySequenceProblem };

const NOT_THE_GRAMMAR = { ok: false, problem: { kind: "notTheGrammar" } } as const;

const isModifierName = (token: string) => ["mod", ...MODIFIER_NAMES].includes(token.toLowerCase());

function readStroke(
  token: string,
  platform: Platform,
): { ok: true; stroke: KeyStroke } | { ok: false; problem: KeySequenceProblem } {
  const parts = token.split("+");
  const last = parts.pop();
  if (!last || parts.some((part) => part === "")) return NOT_THE_GRAMMAR;

  let modifiers: Modifiers = NO_MODIFIERS;
  for (const part of parts) {
    const next = withModifier(modifiers, part, platform);
    if (!next) return { ok: false, problem: { kind: "unknownName", name: part } };
    modifiers = next;
  }
  const pressed = pressedKeyOf(last);
  if (pressed) return { ok: true, stroke: { modifiers, pressed } };
  if (isModifierName(last)) return NOT_THE_GRAMMAR;
  return { ok: false, problem: { kind: "unknownName", name: last } };
}

/**
 * 割り当てのファイルの形式の文字列（例: `mod+k mod+s`）を、`platform` のキーとして読み取る。
 * 読み取れない場合は理由を返す。割り当てられないキーかどうかは判定しない
 */
export function readKeySequence(text: string, platform: Platform): KeySequenceReading {
  const tokens = text.trim().split(/\s+/);
  const double = DOUBLES[tokens.join(" ").toLowerCase()];
  if (double) return { ok: true, sequence: { kind: "double", modifier: double } };
  if (tokens[0] === "" || tokens.length > MAX_STROKES) return NOT_THE_GRAMMAR;

  const strokes: KeyStroke[] = [];
  for (const token of tokens) {
    const read = readStroke(token, platform);
    if (!read.ok) return read;
    strokes.push(read.stroke);
  }
  const [first, ...rest] = strokes;
  return { ok: true, sequence: { kind: "strokes", strokes: [first, ...rest] } };
}

/**
 * 割り当てのファイルの形式の文字列を、`platform` のキーとして読み取る。読み取れない場合は `null` を
 * 返す
 */
export function parseKeySequence(text: string, platform: Platform): KeySequence | null {
  const read = readKeySequence(text, platform);
  return read.ok ? read.sequence : null;
}

/** イベントのキーと修飾キーが、`stroke` と完全に一致する場合に真を返す */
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

export function keyStrokeId({ modifiers, pressed }: KeyStroke): string {
  const held = MODIFIER_NAMES.filter((m) => modifiers[m]);
  const key = pressed.by === "key" ? `key:${pressed.key}` : `code:${pressed.code}`;
  return `${held.join("+")}:${key}`;
}

export function keySequenceId(sequence: KeySequence): string {
  if (sequence.kind === "double") return `double:${sequence.modifier}`;
  return `strokes:${sequence.strokes.map(keyStrokeId).join(" ")}`;
}

/** 2つのキーが同じ場合と、一方が他方の先頭の部分と一致する場合に真を返す */
export function keySequencesOverlap(a: KeySequence, b: KeySequence): boolean {
  if (a.kind === "double" || b.kind === "double") return keySequenceId(a) === keySequenceId(b);
  const shorter = Math.min(a.strokes.length, b.strokes.length);
  return a.strokes
    .slice(0, shorter)
    .every((stroke, i) => keyStrokeId(stroke) === keyStrokeId(b.strokes[i]));
}
