# 製品での使用

このデザインシステムを使用するのは、同じリポジトリの製品だけである。npm の依存関係には追加しない。

## トークンの読み込み

製品の `src/index.scss` が、生成した `dist/scss/_tokens.scss` を読み込んで、値を製品の名前に対応させる。

```scss
@use "../design-system/dist/scss/tokens" as ds;

$font-body: ds.$lm-font-size-body;
```

- コンポーネントの SCSS は、`src/index.scss` だけを読み込む（`@use "@/index.scss" as index;`）。`dist/` を直接読み込まない
- CSS 変数（`dist/css/tokens.css`）ではなく、SCSS の変数を使用する。製品が、`rgba(<変数>, <不透明度>)` のように、コンパイルの時点で値を必要とするためである
- `dist/scss/_tokens.scss` は、文字の大きさ、間隔、角丸を rem で出力する。1rem は10pxである
- 製品だけで意味がある値は、トークンにしないで、製品の SCSS で定義する。ウィンドウの操作のボタンの3色とタイトルバーの高さは `src/index.scss`、サイドバーの幅は `src/pages/AppLayout.scss` で定義している
- `radius.pill` は、文字の大きさに合わせて変化させる値ではないので、px のまま出力する

## CLAUDE.md の規則

次の2つのコメントの間の規則を、`npm run ds:eval` が、評価のケースの `CLAUDE.md` に書き込む。変更した場合は、`npm run ds:eval -- --dry-run` を実行して、`evals/` のファイルを更新する。

製品の `CLAUDE.md` は、このスキルを使用することと、値を `src/index.scss` から選択することを記載している。他の規則は `SKILL.md` に記載している。

<!-- consumer-rules:start -->
## デザインシステム
- UI、SCSS、画面の文言を作成または変更する前に、obs-shogi-design-system スキルを使用する。
- 色、余白、角丸、文字の大きさ、太さ、影には、`src/index.scss` の名前（`index.$font-body` など）だけを使用する。hex、rgb()、px の値を直接記載しない。
- スタイルは、コンポーネントごとの .scss に記載する。Tailwind、CSS-in-JS、CSS Modules を使用しない。
- 既存のコンポーネント（`src/shared/ui/`）を使用する。新しいコンポーネントまたはトークンが必要な場合は、作成する前に質問する。
- 盤、駒台、駒は実物の画像で、トークンの対象に含めない。
<!-- consumer-rules:end -->

## 値を変更した場合

このディレクトリで `npm run ds:build` と `npm run ds:check` を実行する。製品のルートの `npm run verify:ds` は、`ds:check` だけを実行する。製品をビルドして、変更した値が、出力の CSS にあることを確認する。
