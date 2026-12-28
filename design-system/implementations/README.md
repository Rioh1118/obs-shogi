# 実装の例

技術に依存する実装の例だけを配置する。使用する場面、状態、アクセシビリティの規則は、`design_system/components/` の文書が定義する。

React 19 と CSS の例は、`react/<コンポーネントの名前>/` に、`<名前>.jsx`、`<名前>.css`、`index.js` の3ファイルで配置する。`npm run ds:build` が、`dist/react/<名前>/` に出力する。製品は、この例を import しない。

## CSS の規則

- クラスの名前は、接頭辞の `lm-` とコンポーネントの名前にする。種類は `--` で続ける（`lm-button`、`lm-button--primary`）
- 値は、CSS 変数（`var(--lm-*)`）で記載する。`color.text.subtle` の CSS 変数は `--lm-color-text-subtle` である
- コンポーネントのトークン（`--lm-button-*`）を優先する。ない場合は、semantic のトークンを使用する。`--lm-base-*` を参照しない
- フォーカスは `focus.ring.*` で表示する。値を変更しない
- Tailwind、CSS-in-JS、CSS Modules を使用しない
