// 使用方法: node explorations/2026-12-31-hand-stand/capture.mjs --url <開発サーバーの URL> --out <出力先の絶対パス>
// 製品の画面に、駒台の案の CSS を適用して撮影する。画像、測定値（shots.json）、比較のページ（compare.html）を保存する。

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { ALL } from '../../screens/kinds.mjs';
import { installTauriMock } from '../../screens/mock-tauri.mjs';
import { measureScreen } from '../../screens/measure.mjs';
import { FIXTURES, SCENARIOS } from '../../screens/scenarios.mjs';
import { comparePage } from './page.mjs';
import { PLANS, SCENES, SIZES } from './plans.mjs';

const opt = (name) => process.argv[process.argv.indexOf(`--${name}`) + 1];
const url = opt('url');
const out = opt('out');
mkdirSync(out, { recursive: true });

const measure = () => {
  const box = (q) => {
    const r = document.querySelector(q)?.getBoundingClientRect();
    return r && [r.x, r.y, r.width, r.height].map((n) => Math.round(n));
  };
  return { board: box('.game-board__board'), sente: box('.player-hand'), gote: box('.opponent-hand') };
};

async function shoot(browser, scene, size) {
  const scenario = SCENARIOS.find((s) => s.id === scene.id);
  const [width, height] = size.split('x').map(Number);
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.clock.setFixedTime(new Date('2026-12-01T10:00:00+09:00'));
  await page.addInitScript(installTauriMock, FIXTURES[scenario.fixture]);
  await page.goto(url + scenario.url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(900);
  await page.evaluate(() => document.fonts.ready);
  await scenario.steps(page);
  const shots = [];
  for (const plan of PLANS) {
    const style = await page.addStyleTag({ content: plan.css || '/* */' });
    await page.waitForTimeout(250);
    const file = `${scene.id}-${plan.id}@${size}.png`;
    await page.screenshot({ path: path.join(out, file), animations: 'disabled', caret: 'hide' });
    const findings = (await page.evaluate(measureScreen, {})).filter((f) => ALL.includes(f.kind));
    shots.push({ scene: scene.id, plan: plan.id, size, file, ...(await page.evaluate(measure)), findings });
    await style.evaluate((el) => el.remove());
  }
  await context.close();
  return shots;
}

const queue = SIZES.flatMap((size) => SCENES.map((scene) => ({ scene, size })));
const results = [];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    const browser = await chromium.launch();
    for (let job = queue.shift(); job; job = queue.shift()) results.push(...(await shoot(browser, job.scene, job.size)));
    await browser.close();
  }),
);

writeFileSync(path.join(out, 'shots.json'), JSON.stringify(results, null, 1));
writeFileSync(path.join(out, 'compare.html'), comparePage());
for (const r of results) {
  console.log(`${r.file.padEnd(44)} 盤 ${r.board} 先手 ${r.sente} 後手 ${r.gote}${r.findings.length ? ` 違反 ${r.findings.map((f) => f.kind)}` : ''}`);
}
