/** 対の片方。画面に出す形のキー（無ければ `null`）と、その操作の案内の語 */
type HintSide = { key: string | null; label: string };

/**
 * 下の行の案内の1つ（「[H/L] 手順移動/分岐移動」）を、対の2つの操作のキーから作る
 * （仕様 `docs/spec/features/keybindings.md` の「画面に出す形」）。片方にだけキーがあればある方だけを、
 * どちらにも無ければ `null`（案内を出さない）。2つの語が同じなら1つにまとめる（「[J/K] 分岐選択」）
 */
export function pairHint(first: HintSide, second: HintSide): string | null {
  const sides = [first, second].filter(
    (side): side is { key: string; label: string } => !!side.key,
  );
  if (sides.length === 0) return null;
  const keys = sides.map((side) => side.key).join("/");
  const labels = [...new Set(sides.map((side) => side.label))].join("/");
  return `[${keys}] ${labels}`;
}
