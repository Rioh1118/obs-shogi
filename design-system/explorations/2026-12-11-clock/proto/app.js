// 案の画面。製品の撮影を下敷きにし、時計だけを描く。#p=<案>&screen=play&state=<状態>
(() => {
  const { BASES, BOXES } = window.__PROTO__;
  const STATES = window.__STATES__;
  const root = document.getElementById('proto');
  const GLYPH = { black: '☗', white: '☖' };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  /** 減っている数字（主）と、添える数字（副）。持ち時間を使い切ったら、秒読みの残りが主になる */
  function parts(c) {
    if (c.main === null) return { main: '—', sub: null, subLabel: null, mainLabel: null };
    // 持ち時間を使い切った側は、止まっていても次に減るのは秒読み
    if (c.inByo || (c.main === '0:00' && c.byo)) return { main: c.byo, mainLabel: '秒読み', sub: null, subLabel: null };
    return { main: c.main, mainLabel: null, sub: c.byo, subLabel: c.byo ? '秒読み' : null };
  }
  const cls = (c) => (c.main === null ? 'is-wait' : c.urgent ? 'is-urgent' : c.running ? 'is-running' : 'is-stopped');

  function sideA(side, c, turn) {
    const p = parts(c);
    return `<div class="a-side ${turn === side ? 'is-turn' : ''}" data-part="${side === 'black' ? '先手' : '後手'}の時計">
      <span class="a-glyph">${GLYPH[side]}</span>
      <span class="a-name" title="${esc(c.name)}">${esc(c.name)}</span>
      ${p.mainLabel ? `<span class="a-tag">${p.mainLabel}</span>` : ''}
      <span class="a-clock ${cls(c)}">${p.main}</span>
      ${p.sub ? `<span class="a-sub"><span class="a-tag">${p.subLabel}</span>${p.sub}</span>` : ''}
    </div>`;
  }
  const elsewhereButton = (k) => `<button class="${k}-elsewhere" data-part="記録先を開く">盤は別の棋譜です。記録先を開く</button>`;

  function rowA(st, box) {
    return `<div class="a-row" style="top:${box.row.y}px;height:${box.row.h}px">
      ${sideA('white', st.white, st.turn)}${sideA('black', st.black, st.turn)}${st.elsewhere ? elsewhereButton('a') : ''}</div>`;
  }

  function halfC(side, c, turn) {
    const p = parts(c);
    return `<div class="c-half c-${side} ${turn === side ? 'is-turn' : ''}" data-part="${side === 'black' ? '先手' : '後手'}の時計">
      <div class="c-pad">
      <div class="c-who"><span class="c-glyph">${GLYPH[side]}</span><span class="c-name" title="${esc(c.name)}">${esc(c.name)}</span></div>
      <div class="c-time">${p.mainLabel ? `<span class="c-tag">${p.mainLabel}</span>` : ''}<span class="c-clock ${cls(c)}">${p.main}</span>${
        p.sub ? `<span class="c-sub"><span class="c-tag">${p.subLabel}</span>${p.sub}</span>` : ''
      }</div>
      </div>
    </div>`;
  }
  function rowC(st, box) {
    return `<div class="c-row" style="top:${box.row.y}px;height:${box.row.h}px">
      ${halfC('white', st.white, st.turn)}${halfC('black', st.black, st.turn)}${st.elsewhere ? elsewhereButton('c') : ''}</div>`;
  }

  /** 駒台の脇。後手（左の列）は名前の下、先手（右の列）は名前の上 */
  // 箱の内側の余白（8px）ぶん外へ出し、数字の端を駒台の上の名前の端に揃える
  function standB(side, c, turn, hand, elsewhere) {
    const p = parts(c);
    const small = hand.box.w <= 110;
    const pad = 8;
    // 盤が別の棋譜の間は、駒台の上の名前（盤の棋譜の対局者）と別のまとまりに見えるよう離す
    const gap = elsewhere ? 20 : 6;
    const style =
      side === 'white'
        ? `left:${hand.box.x}px;width:${hand.box.w + pad}px;top:${hand.header.y + hand.header.h + gap}px`
        : `left:${hand.box.x - pad}px;width:${hand.box.w + pad}px;bottom:${window.innerHeight - hand.header.y + gap}px`;
    // 盤が別の棋譜のとき、駒台の上の名前は盤の棋譜のもの。時計は同じ場所のまま、対局者名を添える
    const name = esc(c.name) || (side === 'black' ? '先手' : '後手');
    const who = elsewhere ? `<div class="b-whoTag">対局の時計</div><div class="b-who" title="${name}">${GLYPH[side]}${name}</div>` : '';
    return `<div class="b-stand b-${side} ${turn === side ? 'is-turn' : ''} ${small ? 'is-small' : ''}" style="${style}" data-part="${side === 'black' ? '先手' : '後手'}の時計">
      ${who}${p.mainLabel ? `<div class="b-tag">${p.mainLabel}</div>` : ''}
      <div class="b-clock ${cls(c)}">${p.main}</div>
      ${p.sub ? `<div class="b-sub"><span class="b-tag">${p.subLabel}</span> ${p.sub}</div>` : ''}
    </div>`;
  }

  function draw({ p, state }) {
    const size = `${window.innerWidth}x${window.innerHeight}`;
    const st = STATES[state] ?? STATES.main;
    let base;
    if (p === 'c') base = 'row52';
    else if (p === 'b') base = 'none';
    else base = 'row44';
    const key = `${base}-${state}@${size}`;
    const box = BOXES[key];
    if (!box) {
      root.innerHTML = `<p class="missing">下敷きが無い: ${key}</p>`;
      return;
    }
    let overlay = '';
    if (p === 'a') overlay = rowA(st, box);
    else if (p === 'c') overlay = rowC(st, box);
    else if (p === 'b') {
      const [w, b] = box.hands; // 左の列が後手、右の列が先手（見本は先手が手前）
      overlay = standB('white', st.white, st.turn, w, st.elsewhere) + standB('black', st.black, st.turn, b, st.elsewhere);
    }
    root.innerHTML = `<img class="base" src="${BASES[key]}" alt="">${overlay}`;
  }

  const read = () => Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
  window.__setProto = (o) => {
    location.hash = new URLSearchParams(o).toString();
    draw(o);
  };
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || d.type !== 'obs-part') return;
    const el = document.elementFromPoint(d.x, d.y)?.closest('[data-part]');
    e.source?.postMessage({ type: 'obs-part-reply', id: d.id, part: el?.dataset.part ?? null, text: el?.textContent?.trim().slice(0, 60) ?? '' }, '*');
  });
  window.addEventListener('resize', () => draw(read()));
  draw(read());
})();
