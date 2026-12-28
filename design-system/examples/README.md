# 記載の例

規則に従う例（`good/`）と、違反の例（`bad/`）を配置する。

- `good/`: `npm run ds:build` が、`button-usage` を `preview/examples.html` に表示して、`npm run ds:shot` が撮影する。ファイルを追加した場合は、`scripts/build-preview.mjs` にも追加する
- `bad/`: 参考にしない。ファイルの先頭に、違反した規則を1行で記載する。通常の検査の対象に含めない。`ds:check` が、全部のファイルが不合格になることを確認する。`ds:eval` の採点の処理のテストにも使用する
