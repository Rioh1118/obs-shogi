import {
  isSymbolKey,
  type KeySequence,
  type KeyStroke,
} from "@/entities/keybinding/lib/keySequence";

/**
 * macOS のメニューの項目に表示できるキーを返す。表示できない場合は `null` を返す。macOS では、
 * Shift と記号の組を項目に指定しても、そのキーで項目が実行されない
 */
function menuStrokeOf(sequence: KeySequence): KeyStroke | null {
  if (sequence.kind !== "strokes" || sequence.strokes.length !== 1) return null;
  const [stroke] = sequence.strokes;
  const { modifiers, pressed } = stroke;
  if (!modifiers.meta) return null;
  if (modifiers.shift && isSymbolKey(pressed)) return null;
  return stroke;
}

/**
 * Tauri のメニューのライブラリ（muda）が読み取るキーの形式（例: `Control+Command+KeyS`）にする。
 * 読み取れない形式を渡すと、Tauri はエラーを返さないで、キーを表示しない
 */
function acceleratorOf({ modifiers, pressed }: KeyStroke): string {
  const held = [
    modifiers.ctrl && "Control",
    modifiers.alt && "Alt",
    modifiers.shift && "Shift",
    modifiers.meta && "Command",
  ].filter((name): name is string => name !== false);
  const key = pressed.by === "code" ? pressed.code : pressed.key;
  return [...held, key].join("+");
}

/**
 * macOS のメニューの項目に表示するキーを、muda の形式で返す。`sequences` のうち、表示できる最初の
 * キーを使用する。表示できるキーがない場合は `null` を返す
 */
export function menuAcceleratorOf(sequences: readonly KeySequence[]): string | null {
  for (const sequence of sequences) {
    const stroke = menuStrokeOf(sequence);
    if (stroke) return acceleratorOf(stroke);
  }
  return null;
}
