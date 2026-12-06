# dev-terms: 開発の語の、日本語の公式文書での使われ方

プログラミングの概念を、日本語の公式文書（翻訳を含む）がどの語で書いているかの記録。
数と引用だけを置き、どの語を選ぶかは書かない。

本文は [japanese-docs.md](japanese-docs.md)。

## 出典と版

2026-12-06 に取得した。数は各リポジトリの次の版で数えた。

| 資料 | 版（コミット） | 数えた範囲 |
| ---- | -------------- | ---------- |
| Rust の本 日本語版 | `5092e539` | `src/*.md` |
| Rust by Example 日本語版 | `d9ed1fd0` | `src/**/*.md` |
| Pro Git 日本語版 | `bfb44c39` | `*.asc` |
| MDN 日本語版 | `907bc102` | 下の注 |
| Tauri の文書 日本語版 | `37bc3bd9` | 下の注 |
| TypeScript の文書 日本語版 | `40b00e0a` | 下の注 |
| Mozilla 日本語翻訳 wiki | `be7a5a30` | 指針と用語集 |

- Rust の本: https://github.com/rust-lang-ja/book-ja
- Rust by Example: https://github.com/rust-lang-ja/rust-by-example-ja
- Pro Git: https://github.com/progit/progit2-ja
- MDN: https://github.com/mdn/translated-content の `files/ja/web/javascript`、`files/ja/web/api`、`files/ja/glossary`
- Tauri: https://github.com/tauri-apps/tauri-docs の `src/content/docs/ja`
- TypeScript: https://github.com/microsoft/TypeScript-Website-Localizations の `docs/*/ja`。
  日本語版はハンドブックを持たず、ファイルは172件だけ（`documentation`、`tsconfig`、`playground`、`typescriptlang`）
- Mozilla 日本語翻訳 wiki: https://github.com/mozilla-japan/translation/wiki

## ライセンス

引用は数語から1文までにとどめた。

| 資料 | ライセンス |
| ---- | ---------- |
| Rust の本、Rust by Example | Apache-2.0 と MIT |
| Pro Git | CC BY-NC-SA 3.0 |
| MDN | 文章は CC-BY-SA 2.5 |
| Tauri の文書 | MIT |
| TypeScript の文書 | CC BY 4.0 |
| Mozilla 日本語翻訳 wiki | 未定（wiki の Copyrights で議論中） |

## 取り直し方

`git clone --depth 1` で取り、MDN と TypeScript と Tauri は `--filter=blob:none --sparse` で上の範囲だけを取る。
数は `grep -rh -E '<語>' <範囲> | wc -l` の行の数。Rust の本は英語の原文を `<!-- -->` に残しているので、
`<!--` で始まる行を除いた。
