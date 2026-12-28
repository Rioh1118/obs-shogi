// 使用方法: npm run ds:shot
// フォントの描画が OS ごとに異なるので、基準の画像は OS ごとに保存する。

import { test, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const pages = ['index', 'button', 'examples'];

for (const name of pages) {
  test(`preview/${name}.html`, async ({ page }) => {
    await page.goto(pathToFileURL(path.resolve('preview', `${name}.html`)).href);
    await page.evaluate(() => document.fonts.ready);
    await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true });
  });
}

test('Button のフォーカス表示（固定の銅のリング）', async ({ page }) => {
  await page.goto(pathToFileURL(path.resolve('preview', 'button.html')).href);
  await page.keyboard.press('Tab');
  await page.locator('[data-theme="dark"] .lm-button--primary').first().focus();
  await expect(page.locator('.pv-themes')).toHaveScreenshot('button-focus-dark.png');
});
