// design_system/DESIGN.md を生成する（Google Labs DESIGN.md 仕様 alpha の節の順序に従う）。
// 値の正本はトークン JSON。DESIGN.md は「意図と全体像」を他のツールやエージェントへ持ち出すための写し。
// DESIGN.md の仕様にはテーマの概念がないため、dark は dark- 接頭辞の色名と本文で表す。
import fs from 'node:fs';
import path from 'node:path';
import { stringify } from 'yaml';
import { ROOT, config, themeSets, resolve, resolvedType, toCssValue, isAlias } from './lib/tokens.mjs';

const OUT = path.join(ROOT, 'design_system/DESIGN.md');

function section(md, heading) {
  // principles.md などから「## heading」節の本文を取り出す（HTML コメントは除く）
  const m = md.match(new RegExp(`^## ${heading}\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm'));
  const body = m ? m[1].replace(/<!--[\s\S]*?-->/g, '').trim() : '';
  return body;
}

export function genDesignMd() {
  const { sets } = themeSets();
  const light = sets.light.tokens;
  const val = (tokens, p) => toCssValue(resolve(tokens, p), resolvedType(tokens, p));
  const dashed = (p) => p.replace(/^color\./, '').replaceAll('.', '-');

  const colors = {};
  const colorRows = [];
  for (const [p, t] of light) {
    if (!p.startsWith('color.')) continue;
    colors[dashed(p)] = val(light, p);
    colorRows.push(`| \`${dashed(p)}\` | ${t.description ?? ''} |`);
  }
  colors.primary = '{colors.commit-solid}';
  for (const [name, set] of Object.entries(sets)) {
    if (name === 'light') continue;
    for (const [p] of set.tokens) if (p.startsWith('color.')) colors[`${name}-${dashed(p)}`] = val(set.tokens, p);
  }
  colors['focus-ring'] = val(light, 'focus.ring.color');

  const typo = (size, lh) => ({
    fontFamily: val(light, 'font.family.sans'),
    fontSize: val(light, `font.size.${size}`),
    fontWeight: Number(val(light, 'font.weight.regular')),
    lineHeight: Number(val(light, `font.lineHeight.${lh}`)),
  });
  const typography = {
    body: typo('body', 'body'),
    hint: typo('hint', 'body'),
    aux: typo('aux', 'body'),
    section: { ...typo('section', 'body'), fontWeight: Number(val(light, 'font.weight.strong')) },
    title: { ...typo('title', 'body'), fontWeight: Number(val(light, 'font.weight.title')) },
  };
  const pick = (prefix) =>
    Object.fromEntries([...light].filter(([p]) => p.startsWith(prefix)).map(([p]) => [p.slice(prefix.length), val(light, p)]));

  const ref = (p) => {
    // component トークン → DESIGN.md の参照形式
    let t = light.get(p);
    while (t && isAlias(t.value)) {
      const target = t.value.slice(1, -1);
      if (target.startsWith('color.')) return `{colors.${dashed(target)}}`;
      if (target.startsWith('radius.')) return `{rounded.${target.slice(7)}}`;
      if (target.startsWith('space.')) return `{spacing.${target.slice(6)}}`;
      t = light.get(target);
    }
    return val(light, p);
  };
  const components = {
    'button-primary': {
      backgroundColor: ref('button.color.background.primary'),
      textColor: ref('button.color.text.primary'),
      rounded: ref('button.radius'),
      padding: `${val(light, 'button.space.block')} ${val(light, 'button.space.inline')}`,
      typography: '{typography.aux}',
    },
    'button-secondary': {
      backgroundColor: ref('button.color.background.secondary'),
      textColor: ref('button.color.text.secondary'),
      rounded: ref('button.radius'),
      padding: `${val(light, 'button.space.block')} ${val(light, 'button.space.inline')}`,
      typography: '{typography.body}',
    },
  };

  const front = {
    version: 'alpha',
    name: config.brandName,
    description: `${config.brandName} のデザインシステム。値は design_system/tokens/ から生成している。`,
    colors,
    typography,
    rounded: pick('radius.'),
    spacing: pick('space.'),
    components,
  };

  const principles = fs.readFileSync(path.join(ROOT, 'design_system/principles.md'), 'utf8');
  const dos = section(principles, "Do's and Don'ts") || '- 決定していない（design_system/principles.md）。';
  const overview = section(principles, '原則') || '原則は決定していない（design_system/principles.md）。';

  const md = `---
${stringify(front, { lineWidth: 0 }).trim()}
---

<!-- 生成したファイルである。手作業で編集しない。design_system/tokens/ の JSON と principles.md を変更して、npm run ds:build で生成し直す。 -->

# ${config.brandName} Design System

## Overview

緑系の黒い背景、砂色の文字、銅色のアクセントで構成する。盤、駒台、駒は実物の画像で、トークンの対象に含めない。

${overview}

## Colors

色は、用途を示す名前（semantic のトークン）だけを使用する。\`primary\` は、確定のボタンの背景の色（\`commit-solid\`）である。テーマは1つである。

| 名前 | 用途 |
| --- | --- |
${colorRows.join('\n')}

\`focus-ring\` は、フォーカスのリングの色である。固定値で、太さは2px である。変更しない。

## Typography

文字の大きさは、用途で選択する（hint、aux、body、lead、section、title、display、hero）。固定値の下限は、本文が13px、全体が11px である。太さは4段階である。書体は OS の日本語の書体で、数字は幅をそろえる。

## Layout

余白には、2px ごとの段階（spacing の1から12）だけを使用する。同じ番号の角丸と同じ値である。段階にない値が必要な場合は、作成しないで質問する。

## Elevation & Depth

サイドバーと棋譜ペインの本文の背景は \`background-default\` にして、境界を線で区切る。盤と駒台の周囲は \`background-stage\`、ドックは \`background-dock\`、タイトルバーと棋譜ペインの見出しは \`background-sunken\` にする。他の領域を、背景の色の違いで区別しない。影を使用するのは、盤、駒台、ポップオーバー、メニュー、モーダルだけである。

## Shapes

角丸は、用途で選択する（row、control、surface、modal、pill）。外側の領域の角丸を大きくして、内側の要素の角丸は1段階以上小さくする。

## Components

この一覧にあるのは、実装の例の Button（primary、secondary）だけである。コンポーネントは components/_index.md で選択する。

## Do's and Don'ts

${dos}
`;
  fs.writeFileSync(OUT, md);
  return OUT;
}

if (import.meta.url === `file://${process.argv[1]}`) genDesignMd();
