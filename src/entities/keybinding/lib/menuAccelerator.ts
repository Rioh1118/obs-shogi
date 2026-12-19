import {
  isSymbolKey,
  type KeySequence,
  type KeyStroke,
} from "@/entities/keybinding/lib/keySequence";

/**
 * macOS のメニューの項目が右に出せるキーか。1打で、⌘ を含み、Shift と記号の組でないもの。
 *
 * Shift と記号の組（⌘?）は「⇧⌘/」と出て、押しても項目が動かない（`research/keybindings/tauri-and-webviews.md` の V2-15）。
 * 2回押しと続けて打つキーは、メニューのキーにできない
 */
function menuStrokeOf(sequence: KeySequence): KeyStroke | null {
  if (sequence.kind !== "strokes" || sequence.strokes.length !== 1) return null;
  const [stroke] = sequence.strokes;
  const { modifiers, pressed } = stroke;
  if (!modifiers.meta) return null;
  if (modifiers.shift && isSymbolKey(pressed)) return null;
  return stroke;
}

/** 1打を、muda のキーの書き方（`Control+Command+KeyS`）にする。押すキーは `KeyboardEvent.code` の名前で書く */
function acceleratorOf({ modifiers, pressed }: KeyStroke): string {
  const held = [
    modifiers.ctrl && "Control",
    modifiers.alt && "Alt",
    modifiers.shift && "Shift",
    modifiers.meta && "Command",
  ].filter((name): name is string => name !== false);
  // 名前のあるキーの `key`（Enter、ArrowLeft、F1 など）は、同じキーの `code` と同じ文字列
  const key = pressed.by === "code" ? pressed.code : pressed.key;
  return [...held, key].join("+");
}

/**
 * 操作のキーの並びから、メニューの項目の右に出すキーを選ぶ。並びを前から見て、出せる最初の1つ。
 * 出せるものが無ければ `null`（仕様の「macOS のメニュー」）
 */
export function menuAcceleratorOf(sequences: readonly KeySequence[]): string | null {
  for (const sequence of sequences) {
    const stroke = menuStrokeOf(sequence);
    if (stroke) return acceleratorOf(stroke);
  }
  return null;
}
