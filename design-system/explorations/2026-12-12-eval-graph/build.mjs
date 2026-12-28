import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { importKIF } from 'tsshogi';

const here = path.dirname(fileURLToPath(import.meta.url));
const ds = path.resolve(here, '../..');
const out = process.argv[2];
if (!out) throw new Error('出力する HTML のパスを渡す');

const record = importKIF(readFileSync(path.join(ds, 'screens/fixtures/main.kif'), 'utf8'));
if (record instanceof Error) throw record;
const plies = [];
for (let ply = 0; ply < record.moves.length; ply++) {
  record.goto(ply);
  plies.push({ ply, text: ply === 0 ? '開始局面' : record.current.displayText, sfen: record.position.sfen });
}

const tokens = readFileSync(path.join(ds, 'dist/css/tokens.css'), 'utf8');
const page = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><title>評価値のグラフの描き方と操作</title>
<style>${tokens}
${readFileSync(path.join(here, 'page.css'), 'utf8')}</style></head>
<body>
${readFileSync(path.join(here, 'page.html'), 'utf8')}
<script>window.__PLIES__=${JSON.stringify(plies)}</script>
<script>${readFileSync(path.join(here, 'page.js'), 'utf8')}</script>
</body></html>`;
writeFileSync(out, page);
console.log('wrote', out, Math.round(page.length / 1024), 'KB');
