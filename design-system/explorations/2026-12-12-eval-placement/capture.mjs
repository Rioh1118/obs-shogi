// 使用方法: node explorations/2026-12-12-eval-placement/capture.mjs --url <開発サーバーの URL>
// 案の背景にする製品の画面と、評価値を表示する位置を、`assets/` に保存する。

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { SCENARIOS, FIXTURES } from '../../screens/scenarios.mjs';
import { installTauriMock } from '../../screens/mock-tauri.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, 'assets');
const url = process.argv[process.argv.indexOf('--url') + 1] ?? 'http://127.0.0.1:5199';
const SCENES = { review: 'main-late', live: 'play-clock-main' };
const SIZES = ['1464x917', '1024x640'];
const BANDS = { plain: 0, band: 104 };

const rect = (el) => {
  if (!el) return null;
  const b = el.getBoundingClientRect();
  return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
};

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const boxes = {};
for (const [scene, id] of Object.entries(SCENES)) {
  const sc = SCENARIOS.find((s) => s.id === id);
  for (const size of SIZES) {
    for (const [base, band] of Object.entries(BANDS)) {
      const [width, height] = size.split('x').map(Number);
      const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme: 'dark', reducedMotion: 'reduce', locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
      const page = await ctx.newPage();
      page.setDefaultTimeout(10000);
      await page.addInitScript(installTauriMock, FIXTURES[sc.fixture]);
      await page.goto(url + sc.url, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(900);
      await page.evaluate(() => document.fonts.ready);
      await sc.steps(page);
      if (band > 0) {
        const dockH = await page.evaluate(() => document.querySelector('.workspace__dock').getBoundingClientRect().height);
        await page.addStyleTag({ content: `.app-layout{--dock-h:${Math.round(dockH) + band}px!important}` });
        await page.waitForTimeout(500);
      }
      const got = await page.evaluate(
        new Function('rect', `return (${(r) => ({
          dock: r(document.querySelector('.workspace__dock')),
          dockTabs: r(document.querySelector('.dock__tabs')),
          dockBody: r(document.querySelector('.dock__body')),
          kifuPane: r(document.querySelector('.workspace__kifuPane')),
          kifuList: r(document.querySelector('.kifu__list')),
          boardPane: r(document.querySelector('.workspace__boardPane')),
        })})(${rect.toString()})`),
      );
      const key = `${scene}-${base}@${size}`;
      boxes[key] = got;
      await page.screenshot({ path: path.join(out, `${key}.jpg`), type: 'jpeg', quality: 85 });
      console.log('ok', key);
      await ctx.close();
    }
  }
}
await browser.close();
writeFileSync(path.join(out, 'boxes.json'), JSON.stringify(boxes, null, 1));
