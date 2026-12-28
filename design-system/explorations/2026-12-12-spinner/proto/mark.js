(() => {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const num = (n) => n.toLocaleString('ja-JP');

  function countText(c) {
    if (!c) return '';
    return c.done == null ? `${num(c.total)}${c.unit}` : `${num(c.done)} / ${num(c.total)}${c.unit}`;
  }
  const ratio = (c) => (c && c.done != null ? c.done / c.total : null);

  const ring = (big) => `<span class="sp-ring${big ? ' sp-ring--area' : ''}" aria-hidden="true"></span>`;
  const bar = (where, r) =>
    `<span class="sp-bar sp-bar--${where}" aria-hidden="true">${
      r == null ? '<span class="sp-bar__seg"></span>' : `<span class="sp-bar__fill" style="width:${Math.round(r * 100)}%"></span>`
    }</span>`;
  const dots = '<span class="sp-dots" aria-hidden="true"><i></i><i></i><i></i></span>';

  function word(p, text) {
    if (p !== 'c' || !text.endsWith('…')) return `<span class="w-text">${esc(text)}</span>`;
    return `<span class="w-text">${esc(text.slice(0, -1))}${dots}</span>`;
  }
  const extra = (st) =>
    [st.count ? `<span class="w-count">${esc(countText(st.count))}</span>` : '', st.elapsed ? `<span class="w-count">${esc(st.elapsed)}</span>` : '']
      .filter(Boolean)
      .join('');

  function row(p, st) {
    const lead = p === 'a' ? ring(false) : '';
    const line = p === 'b' ? bar('row', ratio(st.count)) : '';
    return `<div class="w-row w-row--${p}" data-part="待ちの行">${lead}<span class="w-say" role="status">${word(p, st.word)}</span>${extra(st)}${line}</div>`;
  }

  function area(p, st) {
    let mark = '';
    if (p === 'a') mark = ring(true);
    if (p === 'b') mark = bar('area', ratio(st.count));
    const stop = st.stop ? `<button type="button" class="w-btn w-btn--neutral w-btn--sm" data-part="中止">${esc(st.stop)}</button>` : '';
    return `<div class="w-area w-area--${p}" data-part="待ちの領域">${mark}<div class="w-line"><span class="w-say" role="status">${word(p, st.word)}</span>${extra(st)}</div>${stop}</div>`;
  }

  function button(p, st) {
    const lead = p === 'a' ? ring(false) : '';
    const line = p === 'b' ? bar('button', null) : '';
    return `<button type="button" class="w-btn w-btn--primary w-btn--md is-busy" aria-disabled="true" aria-busy="true" data-part="保存中のボタン">${lead}${word(p, st.word)}${line}</button>`;
  }

  window.__mark = { row, area, button, countText };
})();
