// 案の画面を1ファイルに組む。下敷きの画像（capture-bases.mjs が撮ったもの）と測った位置を埋め込む
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const ds = path.resolve(here, '../..');
const text = (...p) => readFileSync(path.join(here, ...p), 'utf8');

export async function buildFrame() {
  const assets = path.join(here, 'assets');
  const BASES = Object.fromEntries(
    readdirSync(assets)
      .filter((f) => f.endsWith('.jpg'))
      .map((f) => [f.replace(/\.jpg$/, ''), `data:image/jpeg;base64,${readFileSync(path.join(assets, f)).toString('base64')}`]),
  );
  const BOXES = JSON.parse(text('assets', 'boxes.json'));
  const css = [readFileSync(path.join(ds, 'dist/css/tokens.css'), 'utf8'), text('proto', 'style.css'), text('proto', 'frame.css')].join('\n');
  const payload = JSON.stringify({ BASES, BOXES }).replaceAll('</', '<\\/');
  return `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><title>待ちの表示の案</title><style>${css}</style></head>
<body><div id="proto"></div>
<script>window.__PROTO__=${payload}</script>
<script>${text('proto', 'data.js')}</script>
<script>${text('proto', 'mark.js')}</script>
<script>${text('proto', 'app.js')}</script></body></html>`;
}
