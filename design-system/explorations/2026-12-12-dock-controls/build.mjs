// 撮った今と案（capture.mjs）を、見比べる1枚の HTML にする。画像は埋め込むので、1ファイルで開ける。
//   node explorations/2026-12-12-dock-controls/build.mjs <出力する HTML の絶対パス>
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const ds = path.resolve(here, '../..');
const assets = path.join(here, 'assets');
const out = process.argv[2];
if (!out) throw new Error('出力する HTML のパスを渡す');

const { STATES, SIZES, shots } = JSON.parse(readFileSync(path.join(assets, 'shots.json'), 'utf8'));
const img = (file) => `data:image/jpeg;base64,${readFileSync(path.join(assets, file)).toString('base64')}`;
const IMAGES = {};
for (const key of Object.keys(shots)) {
  IMAGES[key] = img(`${key}.jpg`);
  IMAGES[`${key}-bar`] = img(`${key}-bar.jpg`);
}

const LABELS = {
  analysis: ['検討のタブ', '対局なし'],
  book: ['定跡のタブ', '対局なし'],
  trend: ['推移のタブ', '対局なし'],
  'analysis-game': ['検討のタブ', '対局中'],
  'book-game': ['定跡のタブ', '対局中'],
  'book-long-game': ['定跡のタブ', '対局中・定跡の名前が長い'],
  'trend-game': ['推移のタブ', '対局中'],
  'play-game': ['対局のタブ', '対局中'],
};

const tokens = readFileSync(path.join(ds, 'dist/css/tokens.css'), 'utf8');

const css = `
body { margin: 0; background: var(--lm-color-background-canvas); color: var(--lm-color-text-strong);
  font: 14px/1.7 system-ui, -apple-system, "Hiragino Sans", sans-serif; }
main { max-width: 1180px; margin: 0 auto; padding: 32px 24px 80px; }
h1 { font-size: 22px; margin: 0 0 8px; }
h2 { font-size: 16px; margin: 40px 0 8px; }
p, li { color: var(--lm-color-text-default); }
.lead { font-size: 15px; }
table { border-collapse: collapse; margin: 8px 0 16px; }
th, td { text-align: left; padding: 4px 16px 4px 0; border-bottom: 1px solid var(--lm-color-border-weak); vertical-align: top; }
th { color: var(--lm-color-text-label); font-weight: 600; }
.sizes { position: sticky; top: 0; z-index: 2; background: var(--lm-color-background-canvas); padding: 12px 0; display: flex; gap: 8px; align-items: center; border-bottom: 1px solid var(--lm-color-border-weak); }
.sizes button { background: var(--lm-color-surface-raised); color: inherit; border: 1px solid var(--lm-color-border-default); border-radius: 6px; padding: 4px 12px; font: inherit; cursor: pointer; }
.sizes button[aria-pressed="true"] { border-color: var(--lm-color-accent-default); color: var(--lm-color-text-accent); }
.card { margin: 28px 0; }
.card h3 { font-size: 15px; margin: 0 0 6px; }
.card h3 small { color: var(--lm-color-text-label); font-weight: 400; margin-left: 8px; }
.row { display: grid; grid-template-columns: 3em 1fr; gap: 4px 8px; align-items: center; }
.row .tag { color: var(--lm-color-text-label); font-size: 12px; }
.row img { width: 100%; display: block; border: 1px solid var(--lm-color-border-weak); border-radius: 4px; cursor: zoom-in; }
.note { margin: 6px 0 0 calc(3em + 8px); font-size: 13px; color: var(--lm-color-text-default); }
.note b { color: var(--lm-color-text-accent); font-weight: 600; }
.ok { color: var(--lm-color-text-default); }
dialog { padding: 0; border: 0; background: transparent; max-width: 96vw; }
dialog img { max-width: 96vw; max-height: 92vh; display: block; }
dialog::backdrop { background: rgba(0,0,0,.8); }
`;

const html = `
<main>
  <h1>ドックの操作を、タブで出し分けない案</h1>
  <p class="lead">盤の向き・検討の開始と停止・詰み探索・局面の道具・課題局面に保存・エンジンの設定を、<b>どのタブでもドックの見出しの段の右端に同じ並びで</b>出す。
  対局中は、投了と中断の記号をその左に足す。各タブに残るのは、そのタブの中身だけに効く操作（定跡を開く・閉じる）だけ。</p>

  <table>
    <tr><th>段の並び（左から）</th><td>タブ ／ そのタブの操作 ／（空き。高さ 800px 以下のウィンドウでは読みの量）／ 対局の記号 ／ 検討の状態と記号7つ</td></tr>
    <tr><th>縮まないもの</th><td>タブ、対局の記号、検討の状態と記号7つ</td></tr>
    <tr><th>入りきらないときに譲るもの</th><td>読みの量はノード数と NPS を外す（深さと時間を残す）。定跡は名前を「…」で切り、名前が 120px より狭くなるなら局面数を隠す</td></tr>
  </table>

  <p>画像は製品を見本データで描いて撮ったもの。「案」は見出しの段だけを、ブラウザの中で案の並びに組み替えてある（案の記号は写しなので、押しても動かない）。
  どの場面も検討中。画像を押すと画面全体が出る。</p>

  <div class="sizes" role="group" aria-label="ウィンドウの大きさ"></div>
  <div id="cards"></div>
</main>
<dialog id="zoom"><img alt=""></dialog>
`;

const js = `
const { STATES, SIZES, shots, IMAGES, LABELS } = window.__DATA__;
const SIZE_NAMES = { '1024x640': '1024×640（ウィンドウの下限）', '1464x917': '1464×917（14インチの起動時）' };
let size = SIZES[0];
const sizes = document.querySelector('.sizes');
sizes.innerHTML = '<span>ウィンドウ:</span>' + SIZES.map((s) => '<button type="button" data-size="' + s + '">' + SIZE_NAMES[s] + '</button>').join('');
sizes.addEventListener('click', (e) => { const s = e.target.dataset?.size; if (s) { size = s; render(); } });

function notes(st) {
  const now = shots[st.id + '-now@' + size];
  const plan = shots[st.id + '-plan@' + size];
  const out = [];
  if (plan.overlapPx > 0 || plan.viewClipped || plan.metaClipped) out.push('<b>崩れあり</b>（重なり ' + plan.overlapPx + 'px）');
  else out.push('<span class="ok">崩れなし</span>');
  if (now.metaItems && plan.metaItems && plan.metaItems < now.metaItems) out.push('<b>読みの量を ' + now.metaItems + ' 項目から ' + plan.metaItems + ' 項目に減らした</b>（ノード数と NPS を外した）');
  if (plan.bookCountHidden) out.push('<b>定跡の局面数を隠した</b>');
  if (plan.bookCut) out.push('<b>定跡の名前を「…」で切った</b>');
  if (st.id.startsWith('trend')) out.push('今は推移のタブに操作が1つも無い');
  if (st.id === 'play-game') out.push('今の対局のタブにある向きの記号は、共通の部分の1つにまとまる');
  return out.join('。');
}

function render() {
  sizes.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.size === size)));
  document.getElementById('cards').innerHTML = STATES.map((st) => {
    const [tab, state] = LABELS[st.id];
    const row = (v, tag) => '<span class="tag">' + tag + '</span><img src="' + IMAGES[st.id + '-' + v + '@' + size + '-bar'] + '" data-full="' + st.id + '-' + v + '@' + size + '" alt="' + tab + '・' + state + '・' + tag + '">';
    return '<section class="card"><h3>' + tab + '<small>' + state + '</small></h3><div class="row">' + row('now', '今') + row('plan', '案') + '</div><p class="note">' + notes(st) + '</p></section>';
  }).join('');
}
const zoom = document.getElementById('zoom');
document.addEventListener('click', (e) => {
  const key = e.target.dataset?.full;
  if (key) { zoom.querySelector('img').src = IMAGES[key]; zoom.showModal(); }
  else if (e.target.closest('dialog')) zoom.close();
});
render();
`;

const page = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><title>ドックの操作を、タブで出し分けない案</title>
<style>${tokens}
${css}</style></head>
<body>
${html}
<script>window.__DATA__=${JSON.stringify({ STATES, SIZES, shots, IMAGES, LABELS }).replaceAll('</', '<\\/')}</script>
<script>${js}</script>
</body></html>`;
writeFileSync(out, page);
console.log('wrote', out, Math.round(page.length / 1024), 'KB');
