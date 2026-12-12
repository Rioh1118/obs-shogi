// ドックの共通の操作の案を撮る。製品を見本データで描き、同じ状態の「今」と、見出しの段だけを案の並びに組み替えた「案」を撮る。
//   node explorations/2026-12-12-dock-controls/capture.mjs --url http://127.0.0.1:5199
// 出すもの: assets/<状態>-<now|plan>@<大きさ>.jpg（画面全体）と -bar.jpg（見出しの段の切り抜き）、assets/shots.json（段のはみ出しの数）
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { FIXTURES } from '../../screens/scenarios.mjs';
import { installTauriMock } from '../../screens/mock-tauri.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, 'assets');
const url = process.argv[process.argv.indexOf('--url') + 1] ?? 'http://127.0.0.1:5199';
const APP = '/app/panel/filetree';
const SIZES = ['1024x640', '1464x917'];
/** 定跡の名前が長いときの見本。見本データの定跡の名前を、画面の上でだけ差し替える */
const LONG_BOOK = 'suisho5_kakugawari_koshikakegin_2026-12_merged.db';

const settle = (page, ms = 350) => page.waitForTimeout(ms);
const press = async (page, target) => {
  const loc = typeof target === 'string' ? page.locator(target).first() : target;
  await loc.click();
};
const showTab = async (page, name) => {
  await press(page, page.getByRole('tab', { name, exact: true }));
  await settle(page, 400);
};

/**
 * 案の並びに組み替える。ページの中で動く。
 * 共通の部分（検討の状態の語と記号7つ）と対局の記号は、検討のタブと対局のタブで写し取った HTML を置く（押しても動かない）。
 * 各タブの自前の操作のうち、共通へ移るもの（検討の操作列、対局の操作列）は隠す。
 */
function applyPlan({ common, game, longBook }) {
  const dock = document.querySelector('.dock');
  const style = document.createElement('style');
  style.id = 'plan-style';
  style.textContent = `
    .dock {
      grid-template:
        "tabs view . game common" var(--dock-bar-h)
        "body body body body body" minmax(0, 1fr)
        "meta meta meta meta meta" auto / auto minmax(0, max-content) minmax(0, 1fr) auto auto !important;
    }
    @media (max-height: 800px) {
      .dock {
        grid-template:
          "tabs view meta game common" var(--dock-bar-h)
          "body body body body body" minmax(0, 1fr) / auto minmax(0, max-content) minmax(0, 1fr) auto auto !important;
      }
    }
    .dock > .analysis-controls > .analysis-controls__status,
    .dock > .analysis-controls > .analysis-controls__actions,
    .dock > .play-controls > * { display: none !important; }
    .book-controls { grid-area: view !important; overflow: hidden; }
    [data-plan-hidden] { display: none !important; }
    .plan-group { display: flex; align-items: center; flex: none; min-width: max-content; }
    .plan-group > * { grid-area: auto !important; }
    .plan-common { grid-area: common; }
    .plan-game { grid-area: game; padding-left: 1rem; }
    .plan-game .play-controls__actions { display: flex; gap: 0.4rem; }
  `;
  document.head.append(style);
  if (game) {
    const g = document.createElement('div');
    g.className = 'plan-group plan-game';
    g.innerHTML = game;
    dock.append(g);
  }
  const c = document.createElement('div');
  c.className = 'plan-group plan-common';
  c.innerHTML = common;
  dock.append(c);
  if (longBook) {
    const name = document.querySelector('.book-controls__name');
    if (name) name.textContent = longBook;
  }
  // 入りきらないときに譲る順。読みの量はノード数と NPS を外す（深さと時間を残す）。
  // 定跡は名前を省略記号で切り（製品の今のまま）、それでも入らなければ局面数を隠す。
  // React が持つ節点は消さず、印を付けて隠す（印は removePlan で style ごと効かなくなる）
  const meta = document.querySelector('.dock__meta');
  const stats = meta?.querySelector('.stats-section');
  if (stats && stats.scrollWidth > stats.clientWidth + 1) {
    [...meta.querySelectorAll('.stats-section__item')].slice(1, 3).forEach((el) => { el.dataset.planHidden = ''; });
  }
  // 名前が 120px（全角で8字ほど）より狭く切れるなら、局面数を隠して名前に回す。どの定跡かの方が局面数より大事
  const name = document.querySelector('.book-controls__name');
  if (name && name.scrollWidth > name.clientWidth + 1 && name.clientWidth < 120) {
    document.querySelector('.book-controls__count')?.setAttribute('data-plan-hidden', '');
  }
}

function removePlan() {
  document.getElementById('plan-style')?.remove();
  document.querySelectorAll('[data-plan-hidden]').forEach((el) => el.removeAttribute('data-plan-hidden'));
  document.querySelectorAll('.plan-group').forEach((el) => el.remove());
}

/**
 * 見出しの段の崩れを数える。
 * overlap: 段に並ぶ塊どうしが重なる、またはドックの右端を越える（px の合計）
 * metaClipped: 段に上がった読みの量が切れている。bookCut: 定跡の名前が省略記号で切れている（案ではわざと切る）
 */
function measureBar() {
  const dock = document.querySelector('.dock');
  const d = dock.getBoundingClientRect();
  const tabs = document.querySelector('.dock__tabs').getBoundingClientRect();
  const inBar = (r) => r.width > 0 && r.top < tabs.bottom - 1 && r.bottom > tabs.top + 1;
  const sel = ['.dock__tabs', '.book-controls', '.dock__meta', '.plan-game', '.plan-common',
    '.dock > .analysis-controls > .analysis-controls__status', '.dock > .analysis-controls > .analysis-controls__actions',
    '.dock > .play-controls > .play-controls__status', '.dock > .play-controls > .play-controls__actions'];
  const blocks = sel.flatMap((q) => [...document.querySelectorAll(q)])
    .filter((el) => getComputedStyle(el).display !== 'none')
    .map((el) => {
      // 箱の幅でなく中身の右端を見る（箱の中で切れていたら、それは metaClipped で数える）
      const r = el.getBoundingClientRect();
      return { el, left: r.left, right: r.right, r };
    })
    .filter((b) => inBar(b.r))
    .sort((a, b) => a.left - b.left);
  let overlap = 0;
  for (let i = 1; i < blocks.length; i++) overlap += Math.max(0, blocks[i - 1].right - blocks[i].left);
  overlap += Math.max(0, (blocks.at(-1)?.right ?? 0) - d.right);
  const meta = dock.querySelector('.dock__meta');
  const metaInBar = meta && inBar(meta.getBoundingClientRect());
  const stats = meta?.querySelector('.stats-section');
  const book = dock.querySelector('.book-controls__name');
  const view = dock.querySelector('.book-controls');
  return {
    viewClipped: !!(view && view.scrollWidth > view.clientWidth + 1),
    bookCountHidden: !!dock.querySelector('.book-controls__count[data-plan-hidden]'),
    dockWidth: Math.round(d.width),
    overlapPx: Math.round(overlap),
    metaClipped: !!(metaInBar && stats && stats.scrollWidth > stats.clientWidth + 1),
    metaItems: metaInBar ? meta.querySelectorAll('.stats-section__item:not([data-plan-hidden])').length : null,
    bookNameWidth: book ? Math.round(book.getBoundingClientRect().width) : null,
    bookCut: !!(book && book.scrollWidth > book.clientWidth + 1),
    barHeight: Math.round(tabs.bottom - d.top),
  };
}

/** 状態: 名前、対局中か、見るタブ、定跡の名前を長くするか */
const STATES = [
  { id: 'analysis', tab: '検討', game: false },
  { id: 'book', tab: '定跡', game: false },
  { id: 'trend', tab: '推移', game: false },
  { id: 'analysis-game', tab: '検討', game: true },
  { id: 'book-game', tab: '定跡', game: true },
  { id: 'book-long-game', tab: '定跡', game: true, longBook: true },
  { id: 'trend-game', tab: '推移', game: true },
  { id: 'play-game', tab: '対局', game: true },
];

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const shots = {};
for (const size of SIZES) {
  const [width, height] = size.split('x').map(Number);
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme: 'dark', reducedMotion: 'reduce', locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  await page.addInitScript(installTauriMock, FIXTURES.normal);
  await page.goto(url + APP, { waitUntil: 'domcontentloaded' });
  await settle(page, 900);
  await page.evaluate(() => document.fonts.ready);
  await press(page, page.getByText('角換わり.kif', { exact: true }));
  await settle(page, 700);
  await showTab(page, '検討');
  await press(page, '[title^="検討を開始"]');
  await settle(page, 900);
  // 定跡を開いておく（見本データの最近開いた定跡から）
  await showTab(page, '定跡');
  if (await page.locator('.book-empty__item').count()) {
    await press(page, '.book-empty__item');
    await settle(page, 700);
  }

  const grabCommon = async () => {
    await showTab(page, '検討');
    return page.evaluate(() => ['.analysis-controls__status', '.analysis-controls__actions'].map((q) => document.querySelector(q).outerHTML).join(''));
  };
  let common = await grabCommon();
  let game = null;
  let started = false;

  for (const st of STATES) {
    if (st.game && !started) {
      await press(page, '[aria-label="対局を始める"]');
      await settle(page, 400);
      await press(page, page.locator('.modal').getByRole('button', { name: '対局を始める', exact: true }));
      await settle(page, 700);
      await page.evaluate(() => {
        const now = Date.now();
        window.__obsEmit('game-event', {
          type: 'turnChanged', gameId: 'g1', side: 'black',
          clocks: { black: { mainMs: 0, byoyomiMs: 30000 }, white: { mainMs: 0, byoyomiMs: 30000 }, running: { side: 'black', mainZeroAt: now, byoyomiZeroAt: now + 8000 } },
        });
      });
      await settle(page, 500);
      await showTab(page, '対局');
      game = await page.evaluate(() => {
        const a = document.querySelector('.play-controls__actions').cloneNode(true);
        a.querySelector('button')?.remove(); // 向きは共通の部分にあるので外す
        return a.outerHTML;
      });
      common = await grabCommon();
      started = true;
    }
    await showTab(page, st.tab);
    for (const variant of ['now', 'plan']) {
      if (variant === 'plan') await page.evaluate(applyPlan, { common, game: st.game ? game : null, longBook: st.longBook ? LONG_BOOK : null });
      else if (st.longBook) await page.evaluate((n) => { const el = document.querySelector('.book-controls__name'); if (el) el.textContent = n; }, LONG_BOOK);
      await settle(page, 250);
      const key = `${st.id}-${variant}@${size}`;
      const m = await page.evaluate(measureBar);
      const dockBox = await page.locator('.dock').boundingBox();
      await page.screenshot({ path: path.join(out, `${key}.jpg`), type: 'jpeg', quality: 82 });
      await page.screenshot({
        path: path.join(out, `${key}-bar.jpg`), type: 'jpeg', quality: 90,
        clip: { x: dockBox.x, y: dockBox.y, width: dockBox.width, height: m.barHeight },
      });
      shots[key] = m;
      console.log(key.padEnd(34), JSON.stringify(m));
      if (variant === 'plan') await page.evaluate(removePlan);
      // 長い名前は「今」の撮影で差し替えたので、次の状態のために画面を描き直させる
      if (st.longBook && variant === 'plan') { await showTab(page, '検討'); }
    }
  }
  await ctx.close();
}
await browser.close();
writeFileSync(path.join(out, 'shots.json'), JSON.stringify({ STATES, SIZES, shots }, null, 1));
