// 案の下敷きを撮る。製品の画面を見本データで描き、対局の行を空けるか消して撮り、時計を重ねる位置を測る。
//   node explorations/2026-12-11-clock/capture-bases.mjs --url http://127.0.0.1:5199 [--only <状態>]
// 出すもの: assets/<下敷き>-<状態>@<大きさ>.jpg と assets/boxes.json
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { SCENARIOS, FIXTURES } from '../../screens/scenarios.mjs';
import { installTauriMock } from '../../screens/mock-tauri.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, 'assets');
const args = process.argv.slice(2);
const opt = (n) => (args.indexOf(`--${n}`) >= 0 ? args[args.indexOf(`--${n}`) + 1] : null);
const url = opt('url') ?? 'http://127.0.0.1:5199';

export const STATE_SCENES = {
  main: 'play-clock-main',
  byoyomi: 'play-clock-byoyomi',
  urgent: 'play-clock-urgent',
  waiting: 'play-clock-waiting',
  long: 'play-clock-long',
  elsewhere: 'play-live',
};
export const SIZES = ['1600x1000', '1464x917', '1280x720', '1024x640'];
/** 下敷き: 行の高さ（px）。0 は行を消す */
export const BASES = { row44: 44, row52: 52, none: 0 };

const only = opt('only');
const states = only ? only.split(',') : Object.keys(STATE_SCENES);

async function shoot(browser, state, size, base) {
  const [width, height] = size.split('x').map(Number);
  const sc = SCENARIOS.find((s) => s.id === STATE_SCENES[state]);
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, colorScheme: 'dark', reducedMotion: 'reduce', locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  await page.addInitScript(installTauriMock, FIXTURES[sc.fixture]);
  try {
    await page.goto(url + sc.url, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(900);
    await page.evaluate(() => document.fonts.ready);
    await sc.steps(page);
    const h = BASES[base];
    await page.addStyleTag({
      content:
        h === 0
          ? `.app-layout > .game-row{display:none!important}.app-layout{--game-row-h:0px!important}`
          : `.app-layout > .game-row{height:${h}px!important}.app-layout > .game-row > *{visibility:hidden!important}.app-layout{--game-row-h:${h}px!important}`,
    });
    await page.waitForTimeout(400);
    const boxes = await page.evaluate(() => {
      const r = (el) => {
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
      };
      return {
        row: r(document.querySelector('.app-layout > .game-row')),
        stage: r(document.querySelector('.game-board')),
        hands: [...document.querySelectorAll('.game-board__hand')].map((el) => ({
          box: r(el),
          header: r(el.querySelector('.hand-header')),
          text: el.querySelector('.hand-header')?.textContent ?? '',
        })),
        board: r(document.querySelector('.board-container') ?? document.querySelector('.board')),
      };
    });
    const file = `${base}-${state}@${size}.jpg`;
    await page.screenshot({ path: path.join(out, file), type: 'jpeg', quality: 82, animations: 'disabled', caret: 'hide' });
    return { key: `${base}-${state}@${size}`, file, boxes };
  } finally {
    await ctx.close();
  }
}

mkdirSync(out, { recursive: true });
const boxFile = path.join(out, 'boxes.json');
const all = existsSync(boxFile) ? JSON.parse(readFileSync(boxFile, 'utf8')) : {};
const browser = await chromium.launch();
const queue = [];
for (const state of states) for (const size of SIZES) for (const base of Object.keys(BASES)) queue.push([state, size, base]);
let next = 0;
async function worker() {
  while (next < queue.length) {
    const [state, size, base] = queue[next++];
    for (let i = 0; ; i++) {
      try {
        const got = await shoot(browser, state, size, base);
        all[got.key] = got.boxes;
        console.log('ok', got.key);
        break;
      } catch (e) {
        if (i >= 2) { console.log('NG', state, size, base, String(e).slice(0, 200)); break; }
      }
    }
  }
}
await Promise.all([worker(), worker(), worker(), worker()]);
await browser.close();
writeFileSync(boxFile, JSON.stringify(all, null, 1));
