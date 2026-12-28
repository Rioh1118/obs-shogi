/**
 * `list` の先頭の `consumed` 件が、前回に処理した要素と同じかどうかを返す。
 *
 * 比較するのは、件数と、`consumed - 1` 番目の要素の参照だけである。途中の要素を置き換える配列では、
 * 要素が変わった場合も真を返す。末尾への追加だけで変化する配列に使用する。
 *
 * @param lastConsumed 前回に処理した最後の要素
 */
export function isAppendOnlyContinuation<T>(
  list: readonly T[],
  consumed: number,
  lastConsumed: T | null,
): boolean {
  if (consumed > list.length) return false;
  if (consumed === 0) return true;
  return list[consumed - 1] === lastConsumed;
}
