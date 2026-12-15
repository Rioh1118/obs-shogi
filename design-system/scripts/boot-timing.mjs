// 本番のビルドを開いてから、React が最初に描くまでと、作業画面が出るまでの時間を測る。
//   npm run build                                       先に dist/ を作る
//   npm run ds:boot-timing -- --runs 20                 回数（省くと 20）
//   npm run ds:boot-timing -- --engine chromium         描く側（省くと macOS の製品と同じ WebKit）
//   npm run ds:boot-timing -- --json <file>             1回ごとの値を書き出す
//
// Tauri の呼び出しは screens/mock-tauri.mjs が見本データで答える。測るのは webview の中の時間だけで、
// プロセスの起動とウィンドウを開くまでは入らない。
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium, webkit } from '@playwright/test';
import { FIXTURES } from '../screens/scenarios.mjs';
import { installTauriMock } from '../screens/mock-tauri.mjs';

const ds = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.resolve(ds, '..');
const dist = path.join(repo, 'dist');

const args = process.argv.slice(2);
const opt = (name, fallback = null) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const runs = Number(opt('runs') ?? 20);
const port = Number(opt('port') ?? 5299);
const engine = opt('engine') === 'chromium' ? chromium : webkit;

if (!existsSync(path.join(dist, 'index.html'))) {
  console.error('dist/ が無い。先に `npm run build` を流す');
  process.exit(1);
}

function scriptSizes() {
  const assets = path.join(dist, 'assets');
  return readdirSync(assets)
    .filter((f) => f.endsWith('.js'))
    .map((f) => ({ file: f, kB: statSync(path.join(assets, f)).size / 1000 }))
    .sort((a, b) => b.kB - a.kB);
}

async function startPreview() {
  const child = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
    cwd: repo,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  const stop = () => process.kill(-child.pid, 'SIGTERM');
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      stop();
      reject(new Error('vite preview が起動しなかった'));
    }, 30000);
    child.stdout.on('data', (d) => {
      if (!/Local:|ready in/.test(String(d))) return;
      clearTimeout(timer);
      resolve();
    });
    child.stderr.on('data', (d) => process.stderr.write(d));
    child.on('exit', (code) => reject(new Error(`vite preview が終了した: ${code}`)));
  });
  return { url: `http://127.0.0.1:${port}`, stop };
}

// ページの中で、`#root` から静的な1枚が消えた時刻と、作業画面のルートが出た時刻を取る
function watchMilestones() {
  window.__bootTimes = {};
  const mark = (name) => {
    if (window.__bootTimes[name] === undefined) window.__bootTimes[name] = performance.now();
  };
  const check = () => {
    const root = document.getElementById('root');
    if (root && !document.getElementById('boot-static')) mark('reactFirstRender');
    if (document.querySelector('.app-layout')) mark('workspace');
  };
  new MutationObserver(check).observe(document, { childList: true, subtree: true });
}

async function measureOnce(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1464, height: 917 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.addInitScript(installTauriMock, FIXTURES.normal);
  await page.addInitScript(watchMilestones);
  await page.goto(url + '/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__bootTimes?.workspace !== undefined, null, { timeout: 15000 });
  const times = await page.evaluate(() => window.__bootTimes);
  await context.close();
  return times;
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
const quantile = (xs, q) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * q))];

const server = await startPreview();
let browser;
try {
  browser = await engine.launch();
  await measureOnce(browser, server.url); // 1回目は OS とブラウザの暖機なので捨てる
  const samples = [];
  for (let i = 0; i < runs; i += 1) samples.push(await measureOnce(browser, server.url));

  const sizes = scriptSizes();
  console.log(`JS ${sizes.length} 本、合計 ${sizes.reduce((n, s) => n + s.kB, 0).toFixed(1)} kB（最大 ${sizes[0].file} ${sizes[0].kB.toFixed(1)} kB）`);
  for (const key of ['reactFirstRender', 'workspace']) {
    const xs = samples.map((s) => s[key]);
    console.log(`${key}: 中央値 ${median(xs).toFixed(1)} ms（${runs} 回、10% ${quantile(xs, 0.1).toFixed(1)} 〜 90% ${quantile(xs, 0.9).toFixed(1)}）`);
  }
  const json = opt('json');
  if (json) writeFileSync(json, JSON.stringify({ sizes, samples }, null, 2));
} finally {
  await browser?.close();
  server.stop();
}
