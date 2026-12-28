# デザインシステムの保守の規則

このディレクトリ（製品のリポジトリの `design-system/`）は、デザインシステムを定義する唯一の場所である。同じディレクトリが、Claude Code のスキルでもある。製品の `.claude/skills/obs-shogi-design-system` は、このディレクトリへのシンボリックリンクである。

UI を作成する手順と、デザインシステムを変更する手順は `SKILL.md` に記載している。このファイルには、保守の規則だけを記載する。コマンドは、このディレクトリで実行する。

## 編集するファイルと、生成するファイル

- 編集する: `design_system/`（`DESIGN.md` を除く）、`implementations/`、`lumen.config.json`
- 編集しない。`npm run ds:build` で生成する: `design_system/DESIGN.md`、`dist/`、`preview/`、`SKILL.md` の frontmatter
- 編集しない。実行の結果で、git の対象外である: `evals/results/`、`test-results/`

次の規則に従う。

- 生成したファイルもコミットする。製品のビルドが `dist/` を読み込むためである。編集するファイルを変更した場合は、同じコミットに、生成したファイルを含める。`ds:check` が、生成し直していないファイルを検出する
- 値は、トークンの JSON だけで定義する。JSON は、DTCG 2025.10 の形式で記載する。`ds:build` は、JSON を Style Dictionary で CSS 変数と SCSS に変換して、JSON と `principles.md` から `DESIGN.md` を生成する
- ブランド名は、`lumen.config.json` の `brandName` だけに記載する。編集する文書では、「このデザインシステム」と記載する。`ds:check` が検査する
- `design_system/` には、React の props、CSS のクラスと変数の名前を記載しない。コンポーネントの名前とトークンの名前（`color.text.subtle`）で記載する。製品のコードとの対応を示す場合だけ、製品の名前を記載する。CSS 変数とクラスの名前の規則は `implementations/README.md` に記載する
- 画面の文言の規則は `design_system/content/` にまとめる。コンポーネントとパターンの文書に、同じ規則を記載しない
- 他の製品の資料から、値、コード、文章をコピーしない。学んだ構造と考え方だけを、`references/README.md` の規則に従って記録する

## コマンド

```bash
npm run ds:build                    # 生成するファイルを全部生成し直す
npm run ds:check                    # 完了の前に実行する。不合格の場合は、完了と報告しない
npm run ds:check -- --dir <パス>    # explorations/ の案、または指定したディレクトリを検査する
npm run ds:shot                     # preview/ を撮影して、基準の画像と比較する
npm run ds:shot:update              # 基準の画像を更新する。依頼者の承認の後だけ実行する
npm run ds:eval -- --dry-run        # 評価のケースの形式と、採点の処理を検査する。料金は発生しない
npm run ds:eval                     # スキルがある場合とない場合を比較する。料金が発生するので、実行の前に依頼者に確認する
npm run ds:screens -- --out <パス>  # 製品の全部の画面をフィクスチャで撮影して、違反を数える
npm run ds:boot-timing -- --runs 20 # 起動の画面と作業画面を表示するまでの時間を測定する
npm run ds:compare -- explorations/<案> --work <作業フォルダ>     # 現在の画面と案を、同じ大きさで並べる
npm run ds:compare:serve -- --work <作業フォルダ> --open          # 並べた画面を表示して、感想をファイルに保存する
```

- `ds:screens` に `--strict` を指定すると、違反が1件でもある場合は失敗する。製品の `npm run verify:screens` が使用する。撮影する画面と状態は `screens/scenarios.mjs` で定義する
- `ds:boot-timing` の前に、製品のルートで `npm run build` を実行する。測定するのは webview の中の時間だけで、プロセスの起動の時間は含まない。1回目の測定は、OS とブラウザのキャッシュがない状態の時間になるので、結果に含めない
- `ds:eval` の結果を、以後の比較の基準にする場合は、`evals/results/` の `aggregate-result.json` を、`evals/baselines/<YYYY-MM-DD>-<説明>.json` にコピーする
- `ds:screens` は、ページの時刻を固定して撮影する。固定する時刻は、フィクスチャの全部の日時より後にする
- `ds:screens` と `ds:compare` は、一定の枚数を撮影するたびに、ブラウザを起動し直す。同じブラウザで撮影を続けると、撮影が完了しない場合があるためである。`ds:screens` は、撮影の前に、画面を1回開く。Vite の変換が完了する前に、1枚目を撮影しないようにするためである
- 省略した文字の検査（`noReveal`）は、読み筋と、ツリーの名前を対象にしない。読み筋は、全文を表示する操作を用意しないと決定している。ツリーの名前は、ポインタを重ねると吹き出しで全文を表示する
- フィクスチャの人名とフォルダの名前は、実在しない名前にする。公開するリポジトリなので、利用者の環境の名前を含めない
- `Select` を使用する箇所を追加した場合は、一覧を開いた場面を、`screens/scenarios.mjs` の `SELECT_SCENARIOS` に追加する
- `ds:shot` の色の差の許容値（`threshold`）は 0.02 である。Playwright の既定の値（0.2）では、背景の色を `#2c3639` から `#1b2325` に変更しても検出できない

## 値を変更する手順

1. 変更の理由（画面、または指摘）を確認する
2. トークンの JSON または文書を変更して、`ds:build`、`ds:check`、`ds:shot` の順に実行する
3. `CHANGELOG.md` に記載する
4. 判断の理由を `decisions/` に記録する。値を変更した場合は、必ず理由を記録する
5. 画像の差分を依頼者に示す。基準の画像は、依頼者の承認の後に更新する

## バージョン

`package.json` の `version` と、`CHANGELOG.md` の見出しを一致させる。

- 1.0.0 より前: トークンの名前の削除と変更は minor、トークンの追加、値の変更、文書の変更は patch を増やす
- 1.0.0 以降: トークンの名前の削除と変更は major、トークンとコンポーネントの追加、値の変更は minor、文書の修正は patch を増やす

## 固定値

次の値は `design_system/tokens/locked.json` で定義して、`ds:check` が検査する。外観の都合で変更しないためである。変更するには、理由の記録と、依頼者の明示的な承認が必要である。

- フォーカスの表示: `focus.ring.color` の1本のリング。太さは2px、間隔は2px
- 文字の大きさの下限: 本文は13px、全体は11px。検討のビューの候補手の表が、この大きさで構成されている
- コントラスト比の下限: 文字は4.5:1、文字ではない UI の要素は3:1

行の高さの下限は定義しない。表と一覧の行の間隔が広がるためである。`font.lineHeight.body` は、複数行の文だけに使用する。

新しい文字と背景の組み合わせを使用する場合は、`contrast-pairs.json` に追加する。この検査は、全部の文字を4.5:1で判定する。大きい文字だけに使用する組み合わせは追加しないで、`screens/measure.mjs` が、実際の文字の大きさで判定する。

## トークンの規則

- 3つの層に分ける。`base.*`（基礎の値。直接使用しない）、semantic（`color.text.subtle`）、component（`button.*`）である。1つのコンポーネントだけが使用する値を、semantic に追加しない
- 名前は、分類、プロパティ、修飾の語を、ドットで区切る。値を名前に含めない
- テーマは1つだけである。テーマを追加する場合は、semantic の `color.*` を全部定義する。一部だけを定義したテーマは、`ds:check` が不合格にする
- `$description` を必ず記載する。確定していない値には「仮の値」と記載する
- CSS 変数とクラスの名前の接頭辞は `lm` である（`lumen.config.json` の `cssPrefix`）。元にしたデザインシステムの接頭辞を、変更しないで使用している

## 案と例

- `explorations/` の案を、そのまま `design_system/` にコピーしない。選択した案は、`SKILL.md` のモード C の手順で反映する。選択しなかった案も削除しない
- `examples/bad/` は違反の例である。参考にしない
