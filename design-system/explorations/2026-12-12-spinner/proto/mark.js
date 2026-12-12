// 待ちの表示を、案（a / b / c）と置き方（button / row / area）ごとに組む。見本の1枚（specimen.html）と
// 製品に重ねる画面（app.js）が同じものを使う。
//
// 読み上げ: role="status" を持つのは語だけ。数と経過は外に置く（数が変わるたびに読み上げさせない）。
// 図形は aria-hidden。待っていることは語が言う（状態は語で言う。patterns/status-and-feedback.md）
(() => {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const num = (n) => n.toLocaleString('ja-JP');

  /** 添える数。済みが分かれば「済 / 全」、分からなければ全体 */
  function countText(c) {
    if (!c) return '';
    return c.done == null ? `${num(c.total)}${c.unit}` : `${num(c.done)} / ${num(c.total)}${c.unit}`;
  }
  const ratio = (c) => (c && c.done != null ? c.done / c.total : null);

  // ---- 図形 ----
  const ring = (big) => `<span class="sp-ring${big ? ' sp-ring--area' : ''}" aria-hidden="true"></span>`;
  /** 線。r（0〜1）があれば進み具合を塗る。無ければ区間が流れる */
  const bar = (where, r) =>
    `<span class="sp-bar sp-bar--${where}" aria-hidden="true">${
      r == null ? '<span class="sp-bar__seg"></span>' : `<span class="sp-bar__fill" style="width:${Math.round(r * 100)}%"></span>`
    }</span>`;
  const dots = '<span class="sp-dots" aria-hidden="true"><i></i><i></i><i></i></span>';

  /** 語。C は末尾の「…」を、順に灯る3つの点に置き換える（読み上げは「…」を除いた語） */
  function word(p, text) {
    if (p !== 'c' || !text.endsWith('…')) return `<span class="w-text">${esc(text)}</span>`;
    return `<span class="w-text">${esc(text.slice(0, -1))}${dots}</span>`;
  }
  const extra = (st) =>
    [st.count ? `<span class="w-count">${esc(countText(st.count))}</span>` : '', st.elapsed ? `<span class="w-count">${esc(st.elapsed)}</span>` : '']
      .filter(Boolean)
      .join('');

  /** 行の中。語と横並び */
  function row(p, st) {
    const lead = p === 'a' ? ring(false) : '';
    const line = p === 'b' ? bar('row', ratio(st.count)) : '';
    return `<div class="w-row w-row--${p}" data-part="待ちの行">${lead}<span class="w-say" role="status">${word(p, st.word)}</span>${extra(st)}${line}</div>`;
  }

  /** 領域の真ん中。図形の下に、語と数を1行で添える。長引いたら中止の操作 */
  function area(p, st) {
    let mark = '';
    if (p === 'a') mark = ring(true);
    if (p === 'b') mark = bar('area', ratio(st.count));
    const stop = st.stop ? `<button type="button" class="w-btn w-btn--neutral w-btn--sm" data-part="中止">${esc(st.stop)}</button>` : '';
    return `<div class="w-area w-area--${p}" data-part="待ちの領域">${mark}<div class="w-line"><span class="w-say" role="status">${word(p, st.word)}</span>${extra(st)}</div>${stop}</div>`;
  }

  /** ボタンの中。押せない間も確定の色のまま（disabled の半透明にしない）。aria-disabled で押せないことを伝える */
  function button(p, st) {
    const lead = p === 'a' ? ring(false) : '';
    const line = p === 'b' ? bar('button', null) : '';
    return `<button type="button" class="w-btn w-btn--primary w-btn--md is-busy" aria-disabled="true" aria-busy="true" data-part="保存中のボタン">${lead}${word(p, st.word)}${line}</button>`;
  }

  window.__mark = { row, area, button, countText };
})();
