// 評価値の置き場の案を、製品の画面（capture.mjs が撮った下敷き）に描き込んで並べた1枚の HTML を作る。
//   node explorations/2026-12-12-eval-placement/build.mjs <出力する HTML の絶対パス>
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const ds = path.resolve(here, '../..');
const assets = path.join(here, 'assets');
const out = process.argv[2];
if (!out) throw new Error('出力する HTML のパスを渡す');

const BOXES = JSON.parse(readFileSync(path.join(assets, 'boxes.json'), 'utf8'));
const IMAGES = Object.fromEntries(
  Object.keys(BOXES).map((key) => [key, `data:image/jpeg;base64,${readFileSync(path.join(assets, `${key}.jpg`)).toString('base64')}`]),
);
const tokens = readFileSync(path.join(ds, 'dist/css/tokens.css'), 'utf8');

const page = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><title>評価値の置き場の案</title>
<style>${tokens}
${readFileSync(path.join(here, 'page.css'), 'utf8')}</style></head>
<body>
${readFileSync(path.join(here, 'page.html'), 'utf8')}
<script>window.__DATA__=${JSON.stringify({ BOXES, IMAGES }).replaceAll('</', '<\\/')}</script>
<script>${readFileSync(path.join(here, 'page.js'), 'utf8')}</script>
</body></html>`;
writeFileSync(out, page);
console.log('wrote', out, Math.round(page.length / 1024), 'KB');
