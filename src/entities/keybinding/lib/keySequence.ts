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

/** 続けて打てる打鍵の数の上限 */
const MAX_STROKES = 3;

/** キー。1打から3打までを続けて打つキーか、修飾キーの2回押し */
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
    // Windows と Linux の `meta`（Windows キー、Super キー）は読むが、割り当てられないキー（`unassignable.ts`）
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

/** 読めなかった理由。ファイルの件の知らせの文を分ける（仕様の「ファイル」の読めない件の表） */
type KeySequenceProblem = { kind: "unknownName"; name: string } | { kind: "notTheGrammar" };

/** キーを読んだ結果 */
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
  // `ctrl++a`、`ctrl+`、`+a` は空の部分を持つ
  if (!last || parts.some((part) => part === "")) return NOT_THE_GRAMMAR;

  let modifiers: Modifiers = NO_MODIFIERS;
  for (const part of parts) {
    const next = withModifier(modifiers, part, platform);
    if (!next) return { ok: false, problem: { kind: "unknownName", name: part } };
    modifiers = next;
  }
  const pressed = pressedKeyOf(last);
  if (pressed) return { ok: true, stroke: { modifiers, pressed } };
  // 修飾キーだけの1打は書けない
  if (isModifierName(last)) return NOT_THE_GRAMMAR;
  return { ok: false, problem: { kind: "unknownName", name: last } };
}

/**
 * ファイルに書く形のキーを、その OS のキーとして読む。読めなければ理由を返す。
 *
 * 続けて打つキーは空白で区切り、3打まで（`space f f`）。2回押しは `shift shift`・`ctrl ctrl`・`alt alt` だけ。
 * 書き方の正本は仕様の「ファイルに書く形」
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

/** [`readKeySequence`] の、理由を捨てる形。読めなければ `null` */
export function parseKeySequence(text: string, platform: Platform): KeySequence | null {
  const read = readKeySequence(text, platform);
  return read.ok ? read.sequence : null;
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

/** 1打を1つの文字列にする。同じ1打なら同じ文字列になる */
export function keyStrokeId({ modifiers, pressed }: KeyStroke): string {
  const held = MODIFIER_NAMES.filter((m) => modifiers[m]);
  const key = pressed.by === "key" ? `key:${pressed.key}` : `code:${pressed.code}`;
  return `${held.join("+")}:${key}`;
}

/** キーを1つの文字列にする。同じキーなら同じ文字列になる */
export function keySequenceId(sequence: KeySequence): string {
  if (sequence.kind === "double") return `double:${sequence.modifier}`;
  return `strokes:${sequence.strokes.map(keyStrokeId).join(" ")}`;
}

/**
 * 2つのキーが重なるか。同じキーか、片方がもう片方の始まり（`space` と `space f f`）。
 * 同じ受ける場所で重なると、押したときにどちらの操作か決まらない（仕様の「ファイル」の「読む」）
 */
export function keySequencesOverlap(a: KeySequence, b: KeySequence): boolean {
  if (a.kind === "double" || b.kind === "double") return keySequenceId(a) === keySequenceId(b);
  const shorter = Math.min(a.strokes.length, b.strokes.length);
  return a.strokes
    .slice(0, shorter)
    .every((stroke, i) => keyStrokeId(stroke) === keyStrokeId(b.strokes[i]));
}
