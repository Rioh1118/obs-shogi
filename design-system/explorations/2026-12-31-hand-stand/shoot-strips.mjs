// `names.mjs`、`surfaces.mjs`、`layouts.mjs` が使用する。1列の駒台の案の CSS を、製品の画面に適用して撮影する。

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { installTauriMock } from '../../screens/mock-tauri.mjs';
import { FIXTURES, SCENARIOS } from '../../screens/scenarios.mjs';

const opt = (name) => process.argv[process.argv.indexOf(`--${name}`) + 1];

const EDIT = ['main-trial-rearrange', 'normalWideBoard'];
const FROM = { 'wide-pressed': ['wide-hands'], 'wide-edit': EDIT, 'wide-edit-held': EDIT };

const SCENES = [
  ['wide-edit', '盤を広くする、検討盤で局面を編集'],
  ['wide-edit-held', '盤を広くする、検討盤で局面を編集、駒を選択中'],
  ['wide-hands', '盤を広くする、持ち駒が多い'],
  ['wide-pressed', '盤を広くする、持ち駒を選択中'],
  ['wide-idle', '盤を広くする、持ち駒1枚'],
  ['wide-clock', '盤を広くする、対局中'],
  ['wide-long', '盤を広くする、長い名前'],
  ['create-file', '局面の編集、持ち駒がない'],
  ['create-edited', '局面の編集、駒を選択中'],
  ['study-positions', '課題局面'],
];
const SIZES = ['1600x1000', '1464x917', '1024x640'];

const shrinkBoard = (by) => {
  for (const el of document.querySelectorAll('.workspace--wide-board, .pos-editor__table, .sp-detail__body')) {
    el.style.removeProperty('--board-w');
    if (by) el.style.setProperty('--board-w', `calc(${getComputedStyle(el).getPropertyValue('--board-w')} - ${by} * 0.905)`);
  }
};

export async function shootStrips({ title, plans }) {
const out = opt('out');
mkdirSync(out, { recursive: true });
const boxes = {};
const browser = await chromium.launch();
await Promise.all(
  SCENES.filter(([id]) => !process.argv.includes('--only') || opt('only').split(',').includes(id)).map(async ([id]) => {
    const scenario = SCENARIOS.find((s) => s.id === (FROM[id]?.[0] ?? id));
    for (const size of SIZES) {
      const [width, height] = size.split('x').map(Number);
      const page = await browser.newPage({ viewport: { width, height }, colorScheme: 'dark', reducedMotion: 'reduce', locale: 'ja-JP' });
      await page.clock.setFixedTime(new Date('2026-12-01T10:00:00+09:00'));
      await page.addInitScript(installTauriMock, FIXTURES[FROM[id]?.[1] ?? scenario.fixture]);
      await page.goto(opt('url') + scenario.url, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1200);
      if (scenario.steps) await scenario.steps(page);
      const isHeld = () => page.locator('.hand-container--drop, .hand-container--blocked').count();
      if (id === 'wide-edit' && (await isHeld())) await page.keyboard.press('Escape');
      if (id === 'wide-edit-held' && !(await isHeld())) await page.locator('.game-board__board [data-piece="rook"]').last().click({ force: true });
      if (id.startsWith('wide-edit')) {
        await page.waitForTimeout(200);
        await page.evaluate(() => document.querySelectorAll('.hand-container--strip').forEach((el) => (el.dataset.editing = '')));
        console.log(id, size, '選択中', await isHeld());
      }
      if (id === 'wide-pressed') await page.locator('.opponent-hand [data-piece="silver"]').first().click();
      for (const plan of plans) {
        const style = await page.addStyleTag({ content: plan.css || '/* */' });
        await page.evaluate(shrinkBoard, plan.shrink);
        if (plan.setup) await page.evaluate(plan.setup);
        await page.waitForTimeout(250);
        await page.screenshot({ path: path.join(out, `${id}-${plan.id}@${size}.png`), animations: 'disabled' });
        const board = await page.locator('.game-board__board, .pos-editor__board, .position-board > :nth-child(2)').first().boundingBox();
        boxes[`${id}-${plan.id}@${size}`] = [board.x - (plan.pad ?? 24), board.y - 72, board.width + 2 * (plan.pad ?? 24), board.height + 144, width];
        console.log(id, size, plan.id, '盤の幅', Math.round(board.width));
        if (plan.teardown) await page.evaluate(plan.teardown);
        await style.evaluate((el) => el.remove());
      }
      await page.close();
    }
  }),
);
await browser.close();

const options = (items) => items.map(([v, label]) => `<option value="${v}">${label}</option>`).join('');
writeFileSync(
  path.join(out, 'compare.html'),
  `<!doctype html><html lang="ja"><meta charset="utf-8"><title>${title}</title>
<style>body{margin:0;padding:16px;background:#000;color:#e8e4da;font:14px/1.6 sans-serif}select{font:inherit;padding:4px 8px;margin:0 12px 16px 0}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(600px,1fr));gap:16px}figure{margin:0}figcaption{font-weight:600;min-height:3.2em}
a{display:block;position:relative;overflow:hidden}img{position:absolute;display:block}.whole a{aspect-ratio:auto!important}.whole img{position:static;width:100%!important}</style>
<select id="scene">${options(SCENES)}</select><select id="size">${options(SIZES.map((s) => [s, s]))}</select><label><input type="checkbox" id="whole"> 画面の全体を表示する</label>
<main>${plans.map((p) => `<figure><figcaption>${p.name}</figcaption><a target="_blank"><img data-plan="${p.id}" alt="${p.name}"></a></figure>`).join('')}</main>
<script>const boxes=${JSON.stringify(boxes)};
const show=()=>{document.body.classList.toggle('whole',whole.checked);
document.querySelectorAll('img').forEach((i)=>{const [x,y,w,h,full]=boxes[scene.value+'-'+i.dataset.plan+'@'+size.value];i.src=scene.value+'-'+i.dataset.plan+'@'+size.value+'.png';const a=i.parentElement;a.href=i.src;a.style.aspectRatio=w+'/'+h;
i.style.width=full/w*100+'%';i.style.left=-x/w*100+'%';i.style.top=-y/h*100+'%'})};
scene.onchange=size.onchange=whole.onchange=show;show();</script></html>`,
);
}
