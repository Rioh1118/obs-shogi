// 推移のタブのグラフを、製品のドックと同じ寸法（CSS px）で描く。点に指を置くと手と値、押すと盤がその手へ移る
const PLIES = window.__PLIES__;
const LAST = PLIES.length - 1;
const CLAMP = 2000;

// ---- 見本の評価値（先手から見た値）。形を見せるための作り物
const base = (p) => {
  if (p <= 30) return 40 * Math.sin(p / 4) + p * 2;
  if (p <= 60) return 60 + (p - 30) * 12 + 60 * Math.sin(p / 3);
  if (p <= 61) return 430;
  // 61手目の先手の手で形勢が入れ替わる
  return -900 - (p - 62) * 28 + 120 * Math.sin(p / 2.5);
};
const MATE_FROM = 106;
function value(p, side) {
  if (p >= MATE_FROM) return { mate: -(LAST - p + 1) };
  const offset = side === 'black' ? 35 : -25;
  const noise = 45 * Math.sin(p * 1.9 + (side === 'black' ? 0 : 1.3));
  return { cp: Math.round(base(p) + offset + noise) };
}
const sideOf = (p) => (p % 2 === 1 ? 'black' : 'white');

function seriesFor(kind, upto) {
  const s = [];
  for (let p = 1; p <= upto; p++) {
    const side = sideOf(p);
    const hasValue = kind === 'he' ? side === 'white' : true;
    s.push({ ply: p, side, v: hasValue ? value(p, side) : null });
  }
  return s;
}
function longSeries(n) {
  const s = [];
  for (let p = 1; p <= n; p++) {
    const v = 700 * Math.sin(p / 22) + 250 * Math.sin(p / 7) - (p > 200 ? (p - 200) * 30 : 0) + 60 * Math.sin(p * 2.1);
    const side = sideOf(p);
    s.push({ ply: p, side, v: p > n - 6 ? { mate: -(n - p + 1) } : { cp: Math.round(v + (side === 'black' ? 30 : -30)) } });
  }
  return s;
}

const toY = (v) => (v.mate !== undefined ? (v.mate > 0 ? CLAMP : -CLAMP) : Math.max(-CLAMP, Math.min(CLAMP, v.cp)));
const fmt = (v) => {
  if (!v) return '評価値なし';
  if (v.mate !== undefined) return `評価値 ${v.mate > 0 ? '' : '-'}詰${Math.abs(v.mate)}`;
  return `評価値 ${v.cp > 0 ? '+' : ''}${v.cp}`;
};

// ---- 盤（局面の確認用の簡単なもの。製品の盤ではない）
const KANJI = { p: '歩', l: '香', n: '桂', s: '銀', g: '金', b: '角', r: '飛', k: '玉', '+p': 'と', '+l': '杏', '+n': '圭', '+s': '全', '+b': '馬', '+r': '龍' };
function boardHtml(sfen) {
  const [rows, , hands] = sfen.split(' ');
  let cells = '';
  for (const row of rows.split('/')) {
    let promo = false;
    for (const ch of row) {
      if (ch === '+') { promo = true; continue; }
      if (/\d/.test(ch)) { cells += '<span class="cell"></span>'.repeat(Number(ch)); continue; }
      const key = (promo ? '+' : '') + ch.toLowerCase();
      const gote = ch === ch.toLowerCase();
      cells += `<span class="cell"><span class="pc${gote ? ' pc--gote' : ''}">${KANJI[key]}</span></span>`;
      promo = false;
    }
  }
  const hand = (black) => {
    if (hands === '-') return 'なし';
    const out = [];
    for (const m of hands.matchAll(/(\d*)([a-zA-Z])/g)) {
      const isBlack = m[2] === m[2].toUpperCase();
      if (isBlack === black) out.push(KANJI[m[2].toLowerCase()] + (m[1] || ''));
    }
    return out.join(' ') || 'なし';
  };
  return `<div class="hand">☖ 持駒 ${hand(false)}</div><div class="board">${cells}</div><div class="hand">☗ 持駒 ${hand(true)}</div>`;
}

// ---- グラフ
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function mountScene(root, sc) {
  const state = { ply: sc.startPly, hover: null };
  const wrap = el('section', 'scene');
  wrap.append(el('h3', '', sc.title));
  if (sc.note) wrap.append(el('p', 'scene-note', sc.note));

  let boardBox, listBox;
  if (sc.board) {
    const top = el('div', 'top');
    boardBox = el('div', 'board-box');
    listBox = el('ol', 'kifu');
    for (let p = 0; p <= sc.upto; p++) {
      const li = el('li', '', p === 0 ? '開始局面' : `${p}  ${PLIES[p].text}`);
      li.addEventListener('click', () => set(p));
      listBox.append(li);
    }
    top.append(boardBox, listBox);
    wrap.append(top);
  }

  const dock = el('div', 'dock');
  dock.style.width = `${sc.w}px`;
  const tabs = el('div', 'dock-tabs');
  for (const n of ['検討', '定跡', '対局', '推移']) tabs.append(el('span', n === '推移' ? 'tab tab--on' : 'tab', n));
  const body = el('div', 'dock-body');
  body.style.height = `${sc.h}px`;
  dock.append(tabs, body);
  wrap.append(dock);
  root.append(wrap);

  const VALUE_H = 22;
  const W = sc.w;
  const H = sc.h - VALUE_H;
  const pad = { l: 48, r: 14, t: 8, b: 16 };
  const xmax = Math.max(10, sc.upto + (sc.live ? 10 : 0));
  const X = (p) => pad.l + ((W - pad.l - pad.r) * p) / xmax;
  const Y = (v) => pad.t + ((H - pad.t - pad.b) * (CLAMP - v)) / (2 * CLAMP);
  const pxPerPly = (W - pad.l - pad.r) / xmax;
  const tickStep = [5, 10, 20, 50, 100].find((s) => s * pxPerPly >= 44);
  const r = pxPerPly * 2 >= 8 ? 2.5 : 2;

  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('width', W);
  svg.setAttribute('height', H);
  svg.classList.add('graph');
  const tip = el('div', 'tip');
  const valueLine = el('div', 'value-line');
  body.append(svg, tip, valueLine);

  const byPly = new Map(sc.series.map((s) => [s.ply, s]));

  function draw() {
    let g = '';
    for (const v of [CLAMP, 1000, 0, -1000, -CLAMP]) {
      g += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${Y(v)}" y2="${Y(v)}" class="${v === 0 ? 'g-zero' : 'g-grid'}"/>`;
      if (v % 1000 === 0) g += `<text x="${pad.l - 6}" y="${Y(v) + 4}" class="g-axis" text-anchor="end">${v > 0 ? '+' : ''}${v}</text>`;
    }
    for (let p = 0; p <= xmax; p += tickStep) g += `<text x="${X(p)}" y="${H - 3}" class="g-axis" text-anchor="middle">${p}</text>`;
    if (state.hover !== null) g += `<line x1="${X(state.hover)}" x2="${X(state.hover)}" y1="${pad.t}" y2="${H - pad.b}" class="g-hover"/>`;
    g += `<line x1="${X(state.ply)}" x2="${X(state.ply)}" y1="${pad.t}" y2="${H - pad.b}" class="g-now"/>`;
    for (const side of ['white', 'black']) {
      const pts = sc.series.filter((s) => s.side === side && s.v);
      if (!pts.length) continue;
      g += `<polyline class="g-line g-line--${side}" points="${pts.map((s) => `${X(s.ply).toFixed(1)},${Y(toY(s.v)).toFixed(1)}`).join(' ')}"/>`;
      for (const s of pts) {
        const on = s.ply === state.ply || s.ply === state.hover;
        g += `<circle cx="${X(s.ply).toFixed(1)}" cy="${Y(toY(s.v)).toFixed(1)}" r="${on ? 4 : r}" class="g-pt g-pt--${side}${on ? ' g-pt--on' : ''}"/>`;
      }
    }
    svg.innerHTML = g;

    const cur = byPly.get(state.ply);
    valueLine.textContent = state.ply === 0 ? '開始局面' : `${state.ply}手目 ${PLIES[state.ply]?.text ?? ''}  ${fmt(cur?.v)}`;
    if (state.hover !== null) {
      const h = byPly.get(state.hover);
      tip.textContent = state.hover === 0 ? '開始局面' : `${state.hover}手目 ${PLIES[state.hover]?.text ?? ''}  ${fmt(h?.v)}`;
      tip.style.display = 'block';
      const x = X(state.hover);
      tip.style.left = `${Math.min(x + 10, W - tip.offsetWidth - 4)}px`;
    } else tip.style.display = 'none';

    if (boardBox) {
      boardBox.innerHTML = boardHtml(PLIES[state.ply].sfen);
      [...listBox.children].forEach((li, i) => li.classList.toggle('on', i === state.ply));
      const li = listBox.children[state.ply];
      listBox.scrollTop = li.offsetTop - listBox.clientHeight / 2;
    }
  }

  const plyAt = (evt) => {
    const rect = svg.getBoundingClientRect();
    const p = Math.round(((evt.clientX - rect.left - pad.l) / (W - pad.l - pad.r)) * xmax);
    return Math.max(0, Math.min(sc.upto, p));
  };
  svg.addEventListener('pointermove', (e) => { state.hover = plyAt(e); draw(); });
  svg.addEventListener('pointerleave', () => { state.hover = null; draw(); });
  svg.addEventListener('click', (e) => set(plyAt(e)));
  function set(p) { state.ply = p; draw(); }
  draw();
}

const DOCK_1464 = { w: 1252, h: 157 };
const DOCK_1024 = { w: 864, h: 155 };
const root = document.getElementById('scenes');
mountScene(root, {
  title: '人対エンジン、終局後（先手が人、後手がエンジン）',
  note: '値があるのはエンジンの手（偶数の手）だけなので、線は1本。61手目の人の手で形勢が入れ替わり、62手目の点が跳ねる。',
  series: seriesFor('he', LAST), upto: LAST, startPly: 62, board: true, ...DOCK_1464,
});
mountScene(root, {
  title: 'エンジン同士、終局後',
  note: '先手のエンジンの値（明るい線）と後手のエンジンの値（青い線）。2体の見立ての差が2本の間隔に出る。',
  series: seriesFor('ee', LAST), upto: LAST, startPly: 80, board: true, ...DOCK_1464,
});
mountScene(root, {
  title: '同じ棋譜を最小の窓（1024×640）で',
  series: seriesFor('ee', LAST), upto: LAST, startPly: 80, board: false, ...DOCK_1024,
});
mountScene(root, {
  title: '長い対局（260手）を最小の窓で',
  note: '点の間隔がいちばん詰まる場面。手の名前は見本の棋譜に無いので出ない。',
  series: longSeries(260), upto: 260, startPly: 200, board: false, ...DOCK_1024,
});
mountScene(root, {
  title: 'エンジン同士、対局中（34手目まで）',
  note: '右端は最後の手数に10を足した位置。仮の点は描かず、手が決まるたびに点が1つ足される。',
  series: seriesFor('ee', 34), upto: 34, startPly: 34, board: true, live: true, ...DOCK_1464,
});
