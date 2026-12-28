let last = 0;

/**
 * Rust に渡すリクエストの番号を返す。前の番号より大きく、現在の時刻（ミリ秒）以上である。画面を
 * 読み込み直した後も、前の番号より大きい値になる
 */
export function nextRequestNumber(): number {
  last = Math.max(last + 1, Date.now());
  return last;
}
