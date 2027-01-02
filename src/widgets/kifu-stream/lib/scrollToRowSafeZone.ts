/**
 * 行が一覧の上端または下端から25%の範囲にある場合だけ、スクロールする。
 *
 * @param unit スクロールの位置を、この値の倍数にする。単位はピクセルである。一覧の末尾と、
 * 倍数にすると行が一覧の外に出る場合は、倍数にならない。
 */
export function scrollToRowSafeZone(
  scroller: HTMLElement,
  rowEl: HTMLElement,
  behavior: ScrollBehavior,
  unit = 1,
) {
  const viewH = scroller.clientHeight;
  const rowTop = rowEl.offsetTop;
  const rowH = rowEl.offsetHeight;

  const scrollTop = scroller.scrollTop;
  const viewTop = scrollTop;
  const viewBottom = scrollTop + viewH;

  const safeMargin = Math.round(viewH * 0.25);

  const lookAhead = Math.min(24, Math.round(rowH * 0.4));

  const safeTop = viewTop + safeMargin;
  const safeBottom = viewBottom - safeMargin;

  const rowBottom = rowTop + rowH;

  let target: number | null = null;

  if (rowTop < safeTop) {
    target = rowTop - safeMargin + lookAhead;
  } else if (rowBottom > safeBottom) {
    target = rowBottom - (viewH - safeMargin) - lookAhead;
  }

  if (target == null) return;

  const max = scroller.scrollHeight - viewH;
  const snapped = Math.round(target / unit) * unit;
  const showingRow = Math.min(rowTop, Math.max(rowBottom - viewH, snapped));
  scroller.scrollTo({ top: Math.max(0, Math.min(max, showingRow)), behavior });
}
