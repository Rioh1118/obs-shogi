import fs from 'node:fs';
import path from 'node:path';
import StyleDictionary from 'style-dictionary';
import { ROOT, config, TOKENS_DIR, listTokenFiles } from './lib/tokens.mjs';

/**
 * トークンの JSON から、CSS のカスタムプロパティのファイル（`outFile`）と、製品が読み込む SCSS のファイルを生成する。
 *
 * CSS は、テーマに依存しない値を `:root` に、`semantic` の色と `component` の値を `:root, [data-theme]` に、
 * テーマの色を `[data-theme="<名前>"]` に出力する。要素に `data-theme` を指定すると、その要素の中だけテーマが変わる。
 * SCSS は、カスタムプロパティではなく値を出力する。文字の大きさ、余白、角丸は、1rem を 10px とした rem に変換する。
 * `radius.pill` は px のまま出力する。
 */
export async function buildTokens({ tokensDir = TOKENS_DIR, outFile = path.join(ROOT, 'dist/css/tokens.css') } = {}) {
  const files = listTokenFiles(tokensDir);
  const themeFiles = files.filter((f) => f.includes(`${path.sep}themes${path.sep}`));
  const baseFiles = files.filter((f) => !themeFiles.includes(f));
  const tmp = fs.mkdtempSync(path.join(ROOT, 'node_modules/.cache-ds-'));

  const isColorSemantic = (t) => t.path[0] === 'color';
  const isComponent = (t) => t.filePath.includes(`${path.sep}component${path.sep}`);
  const platform = (destination, selector, filter) => ({
    transformGroup: 'css',
    prefix: config.cssPrefix,
    buildPath: tmp + path.sep,
    files: [{ destination, format: 'css/variables', filter, options: { selector, outputReferences: true, showFileHeader: false } }],
  });

  const sd = new StyleDictionary({
    source: baseFiles,
    log: { warnings: 'disabled', verbosity: 'silent' },
    platforms: {
      root: platform('1-root.css', ':root', (t) => !isColorSemantic(t) && !isComponent(t)),
      themed: platform('2-themed.css', ':root, [data-theme]', (t) => isColorSemantic(t) || isComponent(t)),
    },
  });
  await sd.buildAllPlatforms();

  const parts = [fs.readFileSync(path.join(tmp, '1-root.css'), 'utf8'), fs.readFileSync(path.join(tmp, '2-themed.css'), 'utf8')];

  for (const tf of themeFiles) {
    const name = path.basename(tf, '.tokens.json');
    const sdTheme = new StyleDictionary({
      include: baseFiles.filter((f) => !f.includes(`${path.sep}component${path.sep}`)),
      source: [tf],
      log: { warnings: 'disabled', verbosity: 'silent' },
      platforms: { theme: platform(`3-${name}.css`, `[data-theme="${name}"]`, (t) => t.isSource) },
    });
    await sdTheme.buildAllPlatforms();
    parts.push(fs.readFileSync(path.join(tmp, `3-${name}.css`), 'utf8'));
  }
  const scaleToRem = (t) => ['font', 'space', 'radius'].includes(t.path[0]) && t.path.at(-1) !== 'pill' && (t.$type ?? t.type) === 'dimension';
  StyleDictionary.registerTransform({
    name: 'lm/scale-px-to-rem',
    type: 'value',
    filter: scaleToRem,
    transform: (t) => {
      const v = t.$value ?? t.value;
      const px = typeof v === 'object' ? v.value : parseFloat(v);
      return `${px / 10}rem`;
    },
  });
  StyleDictionary.registerTransform({
    name: 'lm/dimension',
    type: 'value',
    filter: (t) => (t.$type ?? t.type) === 'dimension' && typeof (t.$value ?? t.value) === 'object',
    transform: (t) => {
      const v = t.$value ?? t.value;
      return `${v.value}${v.unit}`;
    },
  });
  const sdScss = new StyleDictionary({
    source: baseFiles.filter((f) => !f.includes(`${path.sep}component${path.sep}`)),
    log: { warnings: 'disabled', verbosity: 'silent' },
    platforms: {
      scss: {
        transforms: ['name/kebab', 'lm/scale-px-to-rem', 'lm/dimension', 'time/seconds', 'color/css', 'fontFamily/css', 'cubicBezier/css', 'shadow/css/shorthand'],
        prefix: config.cssPrefix,
        buildPath: tmp + path.sep,
        files: [{ destination: '_tokens.scss', format: 'scss/variables', options: { outputReferences: false, showFileHeader: false } }],
      },
    },
  });
  await sdScss.buildAllPlatforms();
  const scss = fs.readFileSync(path.join(tmp, '_tokens.scss'), 'utf8');
  fs.rmSync(tmp, { recursive: true, force: true });
  const scssOut = path.join(path.dirname(path.dirname(outFile)), 'scss/_tokens.scss');
  fs.mkdirSync(path.dirname(scssOut), { recursive: true });
  fs.writeFileSync(scssOut, `// ${config.brandName} のトークン。npm run ds:build が design_system/tokens/*.tokens.json から生成する。手作業で編集しない。\n// 値は CSS 変数の参照ではなく、計算した値である。寸法の rem は、1rem を 10px として計算している。\n` + scss.trim() + '\n');

  const header = `/**\n * ${config.brandName} のトークン。npm run ds:build が design_system/tokens/*.tokens.json（DTCG 2025.10 の形式）から生成する。\n * 手作業で編集しない。\n */\n`;
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, header + parts.map((s) => s.trim()).join('\n\n') + '\n');
  return outFile;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = await buildTokens();
  console.log(`wrote ${path.relative(ROOT, out)}`);
}
