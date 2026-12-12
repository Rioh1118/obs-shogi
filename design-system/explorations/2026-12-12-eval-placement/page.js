// 案ごとに、下敷きの画像の上へグラフと対局のエンジンの欄を描く。座標は撮った窓の CSS px
const { BOXES, IMAGES } = window.__DATA__;
const SCALE = 0.42;

const SCENES = [
  { id: 'review', size: '1464x917', name: '終局後の振り返り（検討中）', kind: 'review' },
  { id: 'review-min', size: '1024x640', name: '同じ場面を最小の窓で', kind: 'review' },
  { id: 'ee', size: '1464x917', name: 'エンジン同士の対局中', kind: 'live' },
  { id: 'he', size: '1464x917', name: '人対エンジンの対局中（既定の見え方）', kind: 'live' },
];

// ---- 見本の値（グラフの形を見せるだけ。盤の局面とは合っていない）
const reviewSeries = Array.from({ length: 112 }, (_, i) => Math.round(-11 * i + 160 * Math.sin(i / 6) + 40 * Math.sin(i * 1.7)));
const liveSeries = Array.from({ length: 34 }, (_, i) => Math.round(60 + 260 * Math.sin(i / 5) + i * 14 + 60 * Math.sin(i * 1.3)));

const el = (tag, cls, style = {}, text = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  Object.assign(e.style, style);
  if (text) e.textContent = text;
  return e;
};
const px = (r) => ({ left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });

function graphSvg(series, { w, h, marker, live, labelMove }) {
  const pad = { l: 44, r: 10, t: 8, b: 22 };
  const last = series.length;
  const xmax = Math.max(10, last + 10);
  const X = (i) => pad.l + ((w - pad.l - pad.r) * i) / xmax;
  const Y = (v) => pad.t + ((h - pad.t - pad.b - 18) * (2000 - Math.max(-2000, Math.min(2000, v)))) / 4000;
  const line = (side) =>
    series
      .map((v, i) => [i + 1, v])
      .filter(([m]) => (side === 'b' ? m % 2 === 1 : m % 2 === 0))
      .map(([m, v]) => `${X(m).toFixed(1)},${Y(v).toFixed(1)}`)
      .join(' ');
  const grid = [2000, 1000, 0, -1000, -2000]
    .map((v) => `<line x1="${pad.l}" x2="${w - pad.r}" y1="${Y(v)}" y2="${Y(v)}" class="${v === 0 ? 'g-zero' : 'g-grid'}"/>` + (v % 2000 === 0 ? `<text x="${pad.l - 6}" y="${Y(v) + 4}" class="g-axis" text-anchor="end">${v > 0 ? '+' : ''}${v}</text>` : ''))
    .join('');
  const mk = marker ? `<line x1="${X(marker)}" x2="${X(marker)}" y1="${pad.t}" y2="${Y(-2000)}" class="g-marker"/>` : '';
  const hollow = live ? `<circle cx="${X(last + 1)}" cy="${Y(series[last - 1] + 25)}" r="4" class="g-live"/>` : '';
  const ticks = [0, Math.round(xmax / 2), xmax].map((m) => `<text x="${X(m)}" y="${Y(-2000) + 14}" class="g-axis" text-anchor="middle">${m}</text>`).join('');
  const valueLine = `<text x="${pad.l}" y="${h - 4}" class="g-value">${labelMove}</text>`;
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${grid}${ticks}<polyline points="${line('w')}" class="g-gote"/><polyline points="${line('b')}" class="g-sente"/>${mk}${hollow}${valueLine}</svg>`;
}

function graph(stage, rect, which) {
  const box = el('div', 'ov ov-graph', px(rect));
  const series = which === 'live' ? liveSeries : reviewSeries;
  const opts =
    which === 'live'
      ? { marker: 34, live: true, labelMove: '34手目 ☖８四歩  +412  ・  ○ は考慮中の ☗ の読み' }
      : { marker: 80, live: false, labelMove: '80手目 ☖６七桂  評価値 -860' };
  box.innerHTML = graphSvg(series, { w: rect.w, h: rect.h, ...opts });
  stage.append(box);
}

function tabs(stage, b, names, active) {
  const r = { x: b.dock.x, y: b.dock.y, w: b.dock.w, h: b.dockBody.y - b.dock.y };
  const bar = el('div', 'ov ov-tabs', px(r));
  for (const n of names) bar.append(el('span', n === active ? 'tab tab--on' : 'tab', {}, n));
  stage.append(bar);
}

function cover(stage, r) {
  stage.append(el('div', 'ov ov-cover', px(r)));
}

function note(stage, r, text) {
  const n = el('div', 'ov ov-note', px(r));
  n.append(el('span', '', {}, text));
  stage.append(n);
}

const ENGINES = [
  { mark: '☗', name: '研究用 5本', state: '考慮中', ev: '+132', depth: 24, nodes: '25.4M', pv: '☗７六歩 ☖３四歩 ☗２六歩 ☖８四歩 ☗２五歩 ☖８五歩 ☗７八金 ☖３二金' },
  { mark: '☖', name: 'AOBA_NNUE', state: '待機', ev: '-98', depth: 21, nodes: '18.9M', pv: '☖３四歩 ☗２六歩 ☖４四歩 ☗４八銀 ☖４二飛 ☗６八玉' },
];

function engines(stage, r, list = ENGINES) {
  const box = el('div', 'ov ov-engines', px(r));
  box.append(el('div', 'eng-head', {}, '対局のエンジンの読み'));
  for (const e of list) {
    const row = el('div', 'eng-row');
    row.append(el('span', 'eng-name', {}, `${e.mark} ${e.name}`));
    row.append(el('span', e.state === '考慮中' ? 'eng-state eng-state--on' : 'eng-state', {}, e.state));
    row.append(el('span', 'eng-ev', {}, e.ev));
    row.append(el('span', 'eng-meta', {}, `深さ ${e.depth}  ノード数 ${e.nodes}`));
    row.append(el('span', 'eng-pv', {}, e.pv));
    box.append(row);
  }
  stage.append(box);
}

function folded(stage, b) {
  const r = { x: b.dock.x + 600, y: b.dockBody.y + 10, w: 420, h: 30 };
  const f = el('div', 'ov ov-folded', px(r), '▸ 研究用 5本の読みを見る');
  stage.append(f);
}

// 画像の一部を別の位置へ写す（帯を足したぶん、ドックの中身を下げて見せる）
function shift(stage, key, from, to) {
  const [W, H] = key.split('@')[1].split('x').map(Number);
  stage.append(
    el('div', 'ov', {
      ...px(to),
      backgroundImage: `url(${IMAGES[key]})`,
      backgroundSize: `${W}px ${H}px`,
      backgroundPosition: `-${from.x}px -${from.y}px`,
    }),
  );
}

const kifuGraphRect = (b, size) => {
  const h = size === '1024x640' ? 96 : 128;
  return { x: b.kifuList.x, y: b.kifuList.y + b.kifuList.h - h, w: b.kifuList.w, h };
};
const BAND = 104;
const bandRect = (b) => ({ x: b.dock.x, y: b.dock.y, w: b.dock.w, h: BAND });
function bandDock(stage, key, b) {
  shift(stage, key, { x: b.dock.x, y: b.dock.y, w: b.dock.w, h: b.dock.h - BAND }, { x: b.dock.x, y: b.dock.y + BAND, w: b.dock.w, h: b.dock.h - BAND });
}
const engineRightRect = (b, dy = 0) => ({ x: b.dock.x + 600, y: b.dockBody.y + 6 + dy, w: b.dock.w - 616, h: b.dockBody.h - 14 - (dy ? 0 : 0) });

const CASES = [
  {
    id: 'now',
    title: '今',
    base: () => 'plain',
    draw: {},
    caption: {
      review: 'グラフは無い。検討の候補が下に出る',
      'review-min': '',
      ee: '対局のエンジンの読みは、どこにも出ない',
      he: '同じ',
    },
  },
  {
    id: 'a',
    title: 'A 「評価値」タブ（いまの仕様）',
    base: () => 'plain',
    draw: {
      review: (s, b) => {
        tabs(s, b, ['検討', '定跡', '対局', '評価値'], '評価値');
        cover(s, b.dockBody);
        note(s, { x: b.dock.x, y: b.dockBody.y, w: Math.round(b.dock.w * 0.32), h: b.dockBody.h }, '対局していないので、エンジンの欄は空');
        graph(s, { x: b.dock.x + Math.round(b.dock.w * 0.32), y: b.dockBody.y + 4, w: Math.round(b.dock.w * 0.68) - 8, h: b.dockBody.h - 8 }, 'review');
      },
      ee: (s, b) => {
        tabs(s, b, ['検討', '定跡', '対局', '評価値'], '評価値');
        cover(s, b.dockBody);
        engines(s, { x: b.dock.x + 8, y: b.dockBody.y + 6, w: Math.round(b.dock.w * 0.5) - 16, h: b.dockBody.h - 12 });
        graph(s, { x: b.dock.x + Math.round(b.dock.w * 0.5), y: b.dockBody.y + 4, w: Math.round(b.dock.w * 0.5) - 8, h: b.dockBody.h - 8 }, 'live');
      },
      he: (s, b) => tabs(s, b, ['検討', '定跡', '対局', '評価値'], '対局'),
    },
    caption: {
      review: '振り返りでグラフを見ている間、検討の候補は見えない。候補を見るにはタブを切り替える',
      'review-min': 'グラフはドックの高さ（約150px）に収まる',
      ee: '始めると評価値のタブへ切り替わる。対局者と時計の情報は対局のタブに分かれる',
      he: '対局のタブが前に出る。評価値のタブを開けば相手の読みが見える',
    },
  },
  {
    id: 'b',
    title: 'B 棋譜の欄の下にグラフ、エンジンの読みは対局のタブ',
    base: () => 'plain',
    draw: {
      review: (s, b, size) => graph(s, kifuGraphRect(b, size), 'review'),
      ee: (s, b, size) => {
        graph(s, kifuGraphRect(b, size), 'live');
        cover(s, { x: b.dock.x + 590, y: b.dockBody.y, w: b.dock.w - 590, h: b.dockBody.h });
        engines(s, engineRightRect(b));
      },
      he: (s, b) => {
        cover(s, { x: b.dock.x + 590, y: b.dockBody.y, w: b.dock.w - 590, h: b.dockBody.h });
        folded(s, b);
      },
    },
    caption: {
      review: 'グラフと検討の候補を同時に見られる。棋譜の欄は 22 行から 17 行に減る',
      'review-min': '最小の窓では棋譜の欄が 12 行から 8 行に減る。グラフは幅 227px',
      ee: '対局のタブの右に対局のエンジンの読み。グラフは棋譜の欄の下で伸びる',
      he: 'グラフの場所は畳み、棋譜の欄は元の長さ。相手の読みは1行に畳んであり、押すと開く',
    },
  },
  {
    id: 'c',
    title: 'C 「推移」タブ、エンジンの読みは対局のタブ',
    base: () => 'plain',
    draw: {
      review: (s, b) => {
        tabs(s, b, ['検討', '定跡', '対局', '推移'], '推移');
        cover(s, b.dockBody);
        graph(s, { x: b.dock.x + 8, y: b.dockBody.y + 4, w: b.dock.w - 16, h: b.dockBody.h - 8 }, 'review');
      },
      ee: (s, b) => {
        tabs(s, b, ['検討', '定跡', '対局', '推移'], '対局');
        cover(s, { x: b.dock.x + 590, y: b.dockBody.y, w: b.dock.w - 590, h: b.dockBody.h });
        engines(s, engineRightRect(b));
      },
      he: (s, b) => {
        tabs(s, b, ['検討', '定跡', '対局', '推移'], '対局');
        cover(s, { x: b.dock.x + 590, y: b.dockBody.y, w: b.dock.w - 590, h: b.dockBody.h });
        folded(s, b);
      },
    },
    caption: {
      review: 'グラフは横いっぱいに描ける。候補を見るにはタブを切り替える',
      'review-min': '',
      ee: 'グラフを見るには推移のタブへ切り替える',
      he: '相手の読みは1行に畳んであり、押すと開く',
    },
  },
  {
    id: 'd',
    title: 'D 盤とドックの間に帯、エンジンの読みは対局のタブ',
    base: (scene) => (scene === 'he' ? 'plain' : 'band'),
    draw: {
      review: (s, b, size, key) => {
        bandDock(s, key, b);
        graph(s, bandRect(b), 'review');
      },
      ee: (s, b, size, key) => {
        bandDock(s, key, b);
        graph(s, bandRect(b), 'live');
        cover(s, { x: b.dock.x + 590, y: b.dockBody.y + BAND, w: b.dock.w - 590, h: b.dockBody.h - BAND });
        engines(s, { x: b.dock.x + 600, y: b.dockBody.y + BAND + 6, w: b.dock.w - 616, h: b.dockBody.h - BAND - 12 });
      },
      he: (s, b) => {
        cover(s, { x: b.dock.x + 590, y: b.dockBody.y, w: b.dock.w - 590, h: b.dockBody.h });
        folded(s, b);
      },
    },
    caption: {
      review: 'グラフと検討の候補を同時に見られる。盤の場所が 653px から 549px の高さになる',
      'review-min': '最小の窓では盤の場所が 408px から 304px になる',
      ee: '帯にグラフ、ドックの対局のタブに読み',
      he: '人対エンジンの対局中は帯を畳み、盤は元の大きさ',
    },
  },
];

const root = document.getElementById('cases');
for (const c of CASES) {
  const sec = el('section', 'case');
  sec.id = `case-${c.id}`;
  sec.append(el('h2', '', {}, c.title));
  const grid = el('div', 'grid');
  for (const sc of SCENES) {
    const base = c.base(sc.id);
    const key = `${sc.kind}-${base}@${sc.size}`;
    const b = BOXES[key];
    const [W, H] = sc.size.split('x').map(Number);
    const fig = el('figure', 'mock');
    fig.append(el('figcaption', 'mock-title', {}, `${sc.name}（${sc.size.replace('x', '×')}）`));
    const frame = el('div', 'frame', { width: `${W * SCALE}px`, height: `${H * SCALE}px` });
    const stage = el('div', 'stage', { width: `${W}px`, height: `${H}px`, transform: `scale(${SCALE})` });
    stage.append(el('img', '', {}, ''));
    stage.firstChild.src = IMAGES[key];
    const draw = c.draw[sc.id] ?? (sc.id === 'review-min' ? c.draw.review : null);
    if (draw) draw(stage, b, sc.size, key);
    frame.append(stage);
    frame.title = '押すと大きく見る';
    frame.addEventListener('click', () => openLarge(stage, W, H, `${c.title} ・ ${sc.name}`));
    fig.append(frame);
    const cap = c.caption[sc.id];
    if (cap) fig.append(el('p', 'mock-cap', {}, cap));
    grid.append(fig);
  }
  sec.append(grid);
  root.append(sec);
}

// 押した1枚を窓いっぱいに見る。Esc か外側を押すと閉じる
function openLarge(stage, W, H, title) {
  const scale = Math.min(1, (innerWidth - 48) / W, (innerHeight - 80) / H);
  const back = el('div', 'large');
  back.append(el('div', 'large-title', {}, `${title}（押すか Esc で閉じる）`));
  const frame = el('div', 'frame', { width: `${W * scale}px`, height: `${H * scale}px` });
  const copy = stage.cloneNode(true);
  copy.style.transform = `scale(${scale})`;
  frame.append(copy);
  back.append(frame);
  const close = () => { back.remove(); removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  back.addEventListener('click', close);
  addEventListener('keydown', onKey);
  document.body.append(back);
}
