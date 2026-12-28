/** 行を選択するキーの案内を返す。割り当てたキーがない場合は、矢印キーだけを案内する。 */
export function selectHint(nextKey: string | null, previousKey: string | null): string {
  const keys = [nextKey, previousKey].filter((key) => key !== null);
  return keys.length > 0 ? `↑↓ 選択（${keys.join("・")} も）` : "↑↓ 選択";
}
