/**
 * フォルダ選択の画面に表示する、作業画面の例の画像（`src/assets/start-preview.webp`）を作成する。
 * 作業画面の外観を変更した場合に実行する。
 *
 *   npm run ds:start-preview -- --url http://127.0.0.1:5199
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve(import.meta.dirname, '..');
const SCENE = 'main-analyzing';
const SIZE = '1464x1100';
const SCALE = 1.5;
const TITLE_BAR_HEIGHT = 38;

const out = mkdtempSync(path.join(tmpdir(), 'start-preview-'));
execFileSync(
  process.execPath,
  ['scripts/screens.mjs', '--only', SCENE, '--sizes', SIZE, '--scale', String(SCALE), '--out', out, ...process.argv.slice(2)],
  { cwd: root, stdio: 'inherit' },
);

const png = readFileSync(path.join(out, `${SCENE}@${SIZE}.png`)).toString('base64');
const browser = await chromium.launch();
const page = await browser.newPage();
const webp = await page.evaluate(
  async ({ data, top }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height - top;
    canvas.getContext('2d').drawImage(image, 0, -top);
    return canvas.toDataURL('image/webp', 0.86).split(',')[1];
  },
  { data: png, top: TITLE_BAR_HEIGHT * SCALE },
);
await browser.close();
rmSync(out, { recursive: true });

const target = path.resolve(root, '../src/assets/start-preview.webp');
writeFileSync(target, Buffer.from(webp, 'base64'));
console.log(`${target} を作成しました`);
