/**
 * 下の行の「↑↓ 選択」に添える、固定でないキー（仕様 `docs/spec/features/keybindings.md` の「画面に出す形」）。
 * 渡すのは「次の行へ」「前の行へ」のキーの並びの1つ目。片方にだけあればある方だけを、どちらにも無ければ何も添えない
 */
export function selectHint(nextKey: string | null, previousKey: string | null): string {
  const keys = [nextKey, previousKey].filter((key) => key !== null);
  return keys.length > 0 ? `↑↓ 選択（${keys.join("・")} も）` : "↑↓ 選択";
}
