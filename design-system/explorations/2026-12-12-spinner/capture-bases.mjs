// 案の下敷きを撮る。製品の画面を見本データで描き、待ちの表示がある所を空けて撮り、案を重ねる位置を測る。
//   node explorations/2026-12-12-spinner/capture-bases.mjs --url http://127.0.0.1:5241 [--only <画面,…>]
// 出すもの: assets/<base|cur>-<画面>@<大きさ>.jpg と assets/boxes.json
//   cur  … 今の製品。待っているコマンドの応答を止め（見本データの hang）、そのまま撮る
//   base … 同じ画面から、待ちの表示（または盤）を隠して撮る。案はこの上に描く
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { FIXTURES } from '../../screens/scenarios.mjs';
import { installTauriMock } from '../../screens/mock-tauri.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, 'assets');
const args = process.argv.slice(2);
const opt = (n) => (args.indexOf(`--${n}`) >= 0 ? args[args.indexOf(`--${n}`) + 1] : null);
const url = opt('url') ?? 'http://127.0.0.1:5241';

export const SIZES = ['1464x917', '1280x720', '1024x640'];
const APP = '/app/panel/filetree';
const modal = (name, params = {}) => `${APP}?${new URLSearchParams({ modal: name, ...params })}`;
const settle = (page, ms = 350) => page.waitForTimeout(ms);

async function press(page, locator) {
  const el = typeof locator === 'string' ? page.locator(locator).first() : locator;
  try {
    await el.click({ timeout: 1500 });
  } catch {
    await el.dispatchEvent('click');
  }
}
const openKifu = async (page) => {
  await press(page, page.locator('.node-box').filter({ hasText: '角換わり.kif' }).first());
  await page.waitForSelector('.kifu__list', { timeout: 5000 }).catch(() => {});
  await settle(page, 400);
};

const rect = (b) => ({ x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) });

/**
 * 画面ごとの撮り方。
 *   hang   応答を止めるコマンド（今の製品の待ちを出す）
 *   hide   base で隠すもの（CSS）
 *   measure 案を重ねる位置。ページの中で走る
 *   cur    今の製品を別の撮り方で撮るとき（盤は、読み込みの間ようこその画面のまま）
 */
const SCREENS = {
  search: {
    hang: ['read_kifu_headers'],
    url: modal('file-search'),
    steps: async () => {},
    measure: () => {
      const line = [...document.querySelectorAll('.file-search *')].find(
        (el) => el.children.length === 0 && el.textContent.startsWith('対局の情報を読み込んで'),
      );
      const row = line?.closest('.notice--inline') ?? line;
      row?.setAttribute('data-hide', '');
      const b = row.getBoundingClientRect();
      return { row: { x: b.x, y: b.y, width: b.width, height: b.height } };
    },
  },
  board: {
    hang: [],
    url: APP,
    steps: openKifu,
    measure: () => {
      const board = document.querySelector('.game-board');
      for (const el of board.children) el.setAttribute('data-hide', '');
      const list = document.querySelector('.kifu__list');
      if (list) for (const el of list.children) el.setAttribute('data-hide', '');
      const b = board.getBoundingClientRect();
      return { area: { x: b.x, y: b.y, width: b.width, height: b.height } };
    },
    cur: { hang: ['read_file'], url: APP, steps: async (page) => {
      await press(page, page.locator('.node-box').filter({ hasText: '角換わり.kif' }).first());
      await settle(page, 700);
    } },
  },
  settings: {
    hang: ['load_presets'],
    url: modal('settings', { tab: 'engine' }),
    steps: async (page) => settle(page, 300),
    measure: () => {
      const p = document.querySelector('.engineTab__loading');
      p.setAttribute('data-hide', '');
      const own = p.getBoundingClientRect();
      const parent = p.parentElement.getBoundingClientRect();
      const modalBox = p.closest('.modal').getBoundingClientRect();
      // 領域: 読み込み中の段落の上端から、モーダルの下端の手前まで
      const bottom = modalBox.bottom - 8;
      return {
        row: { x: own.x, y: own.y, width: parent.width, height: own.height },
        area: { x: parent.x, y: own.y, width: parent.width, height: bottom - own.y },
      };
    },
  },
  save: {
    hang: ['write_kifu_to_file'],
    url: APP,
    steps: async (page) => {
      await openKifu(page);
      await press(page, '[aria-label="棋譜の情報を編集"]');
      await settle(page, 500);
      const input = page.locator('.modal input[type=text]').first();
      await input.fill(`${await input.inputValue()} 改`);
      await settle(page, 200);
      await press(page, page.locator('.modal').getByRole('button', { name: '保存', exact: true }));
      await settle(page, 500);
    },
    measure: () => {
      // 「キャンセル」と「保存中…」の並びを丸ごと隠し、案の側で2つとも描く（案によってボタンの幅が変わるため）
      const button = [...document.querySelectorAll('.modal .uiBtn')].find((b) => b.textContent.trim() === '保存中…');
      const cancel = [...button.parentElement.querySelectorAll('.uiBtn')].find((b) => b.textContent.trim() === 'キャンセル');
      button.parentElement.setAttribute('data-hide', '');
      const b = button.getBoundingClientRect();
      const c = cancel.getBoundingClientRect();
      return { button: { x: b.x, y: b.y, width: b.width, height: b.height }, cancel: { x: c.x, y: c.y, width: c.width, height: c.height } };
    },
  },
};

async function open(browser, size, hang, target, steps) {
  const [width, height] = size.split('x').map(Number);
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, colorScheme: 'dark', reducedMotion: 'reduce', locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  await page.addInitScript(installTauriMock, { ...FIXTURES.normal, hang });
  await page.goto(url + target, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(900);
  await page.evaluate(() => document.fonts.ready);
  await steps(page);
  return { ctx, page };
}

const shot = (page, file) => page.screenshot({ path: path.join(out, file), type: 'jpeg', quality: 84, animations: 'disabled', caret: 'hide' });

async function capture(browser, screen, size) {
  const s = SCREENS[screen];
  const boxes = {};
  // 今の製品
  const c = s.cur ?? s;
  {
    const { ctx, page } = await open(browser, size, c.hang, c.url, c.steps);
    try {
      await shot(page, `cur-${screen}@${size}.jpg`);
    } finally {
      await ctx.close();
    }
  }
  // 下敷き
  const { ctx, page } = await open(browser, size, s.hang, s.url, s.steps);
  try {
    const got = await page.evaluate(s.measure);
    for (const [k, b] of Object.entries(got)) boxes[k] = rect(b);
    await page.addStyleTag({ content: '[data-hide]{visibility:hidden!important}' });
    await settle(page, 150);
    await shot(page, `base-${screen}@${size}.jpg`);
  } finally {
    await ctx.close();
  }
  return boxes;
}

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const boxFile = path.join(out, 'boxes.json');
const all = existsSync(boxFile) ? JSON.parse(readFileSync(boxFile, 'utf8')) : {};
const only = opt('only')?.split(',') ?? Object.keys(SCREENS);
const queue = [];
for (const screen of only) for (const size of SIZES) queue.push([screen, size]);
let next = 0;
async function worker() {
  while (next < queue.length) {
    const [screen, size] = queue[next++];
    for (let i = 0; ; i++) {
      try {
        all[`${screen}@${size}`] = await capture(browser, screen, size);
        console.log('ok', screen, size, JSON.stringify(all[`${screen}@${size}`]));
        break;
      } catch (e) {
        if (i >= 2) {
          console.log('NG', screen, size, String(e).slice(0, 300));
          break;
        }
      }
    }
  }
}
await Promise.all([worker(), worker(), worker()]);
await browser.close();
writeFileSync(boxFile, `${JSON.stringify(all, null, 1)}\n`);
