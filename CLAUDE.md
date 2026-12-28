# obs-shogi

Tauri v2 のデスクトップアプリである（React 19、TypeScript、SCSS、Rust）。将棋の棋譜を研究する環境を提供する。

## 検証

変更の後に、変更したファイルに対応するコマンドを実行する。

```bash
npm run verify          # tsc -b、lint、Vitest、check:deadcode、check:prose、check:notices
npm run verify:rust     # cargo fmt、clippy、cargo test、check:rustdoc-warnings、check:notices
npm run test:hooks      # フック（.claude/hooks/verify-gate.sh）のテスト。verify には含まれない
npm run verify:ds       # デザインシステム（design-system/）の検査。初回は design-system で npm ci と npx playwright install chromium を実行する
npm run verify:screens  # 画面を変更した場合。全部の画面をフィクスチャで撮影して、はみ出しなどの違反を数える
npm run build           # SCSS を変更した場合。npm run verify はビルドを含まない
```

- `git commit` を実行すると、フック（`.claude/hooks/verify-gate.sh`）が、変更したファイルの種類に対応するコマンドを先に実行する。コマンドが失敗した場合は、コミットは作成されない。原因を修正する。検証を省略しない。フックが `git commit` のコマンドそのものを拒否した場合は、フックのメッセージが、拒否した理由を説明する
- 検証のコマンドに合格してから `git commit` を実行する。フックがコミットを拒否すると、lint-staged が作業ツリーを元に戻して、直前の編集が失われる
- 作業を「完了」と報告する前に、該当するコマンドに合格する。合格していない場合は「未検証」と記載する
- 手元の検証は macOS だけで実行される。Windows だけで実行されるコード（`#[cfg(windows)]`）は、CI の `Tests on Windows` で初めて失敗する。OS によって異なるコードの規則は `docs/rules/rust.md` に記載している

## 作業の手順

- コードを変更する前に `/gl-kit-code:implement` を読む。新しい機能の仕様と、標準に合わせる変更の仕様は、`/gl-kit-code:intake` から開始する
- 判断が必要な場合は、人に質問しないで `/gl-kit:decide` で決定する。人に質問する条件は `docs/rules/decisions.md` に記載した4つだけである。依頼者は最後の PR の差分で確認する。確認を依頼する判断は PR の本文の確認事項に記載する
- 変更のリスクの判定（`/gl-kit-code:implement` の手順7）では、`shared/` と `entities/` の変更と、レイヤーの境界を越える import の追加と削除を、複数の箇所から使用されるコードの変更として扱う
- 作業の範囲の外で見つけた問題は、6週間以内に着手する場合は Issue を作成する（`/write-issue`）。それ以外は `docs/IDEAS.md` に1行を追加する（`docs/OPERATING-MODEL.md`）
- Issue を読む前と、Issue に書き込む前に、`docs/issue-guidelines.md` を読む
- 画面を変更する前に、`docs/spec/` の該当する仕様書を読む。仕様書が実際の動作と一致しなくなった場合は、同じ PR で仕様書を修正する
- UI、SCSS、画面の文言を作成または変更する前に、`obs-shogi-design-system` スキルを使用する。段階の分け方、色の選択、ホバーの方向、重なりの順序は決定済みなので、作業の中で決定し直さない。値は `src/index.scss` のトークンから選択する。不足するトークンはデザインシステム（`design-system/`）に追加する
- レビューの基準と出力の形式は `REVIEW.md` に、手順は `/gl-kit-code:review-and-fix` に従う。レビューは2回で終了する。成果は修正した指摘の数ではなく、追加した自動検査の数で数える
- 自動検査にできる指摘は自動検査を作成してから完了にする。同じ指摘が発生した回数は `.claude/knowledge/mechanization-backlog.md` に記録している。この記録を確認しないで、「1回目なので自動検査を追加しない」と判断しない
- 同じ失敗が2回発生するまで、規則を追加しない。1回目は規則ではなくテストを作成する
- PR を作成する前に、`/organize-commits` でコミットを組み直す。コミットの規則は `docs/rules/commits.md` に記載している

## PR

- 画面の見た目を変更する PR は、変更の前後の画面の画像を、`pr-screenshots` ブランチの `pr-<番号>/` に追加して、`raw.githubusercontent.com` の URL で本文に埋め込む。`push` が必要なので、人の許可を得る
- 画面の見た目を変更しない PR は、本文にそのことを記載して、`main` と全部の画面を撮影して比較した結果（`ds:screens` の画素の一致）を記載する。`main` の画面も同じチェックアウトで撮影する。worktree に `node_modules` をリンクすると、Vite がフォントを配信しないで、全部の画面が一致しなくなる
- `gh pr edit --body` は、エラーを表示しないで失敗する。`gh api -X PATCH repos/OWNER/REPO/pulls/N -F body=@file` を使用する
- 主チェックアウトで起動したセッションが worktree に移動しても、スキルは、起動した場所のファイルが読み込まれる。`.claude/skills/` を変更したブランチをレビューする場合は、適用する規則の全文を、プロンプトに記載する

## 文書の場所

- 用語: `CONTEXT.md`。開発の語は日本語の公式文書の語を使用して、訳語と比喩に置き換えない。使用しない語は `node scripts/check-prose-terms.mjs <パス>` で検査する
- 設計の規則: `docs/rules/`
- コメントの規則: `CONTRIBUTING.md` の「コメントの規則」。コメントは最後の手段である。作成してよいコメントは5種類だけである。該当すると判断できないコメントは作成しない。該当すると判断できない既存のコメントは削除する
- 画面と機能の仕様: `docs/spec/`

## 手作業で編集しないファイル

- `THIRD-PARTY-NOTICES.md`: 依存関係を追加または削除した場合は、`npm run notices` で生成し直す
- `design-system/` の生成物（`design_system/DESIGN.md`、`dist/`、`preview/`、`SKILL.md` の frontmatter）: `design-system/` で `npm run ds:build` を実行して生成し直す

## テストについて報告する場合

- TypeScript のテストの件数は `npm run test` の出力の末尾から取得する。Rust のテストの件数は `cargo test` の出力の末尾からは取得できない（合計を表示しない）。`src-tauri/tests/test_count_minimum.rs` の `EXPECTED_MIN` は件数の下限で、現在の件数ではない
- テストの量は領域によって大きく異なる。対局の状態機械（`src-tauri/src/engine/game/`）は、コードを意図的に誤った内容に変更して、テストが失敗することを確認している。エンジンのプロセスが必要な処理を検査するテストは、テスト用のエンジンを起動するテストだけで、Unix だけで実行される。実際のエンジンを起動するテストは、1つもない
- `src-tauri/tests/` のテストの大部分はソースコードを検査するテストで、動作を検査しない。`cargo test` に合格しても、Rust のコードが正しく動作することにはならない。「テストに合格したので安全である」と報告しない
- `src-tauri/tests/engine_timeouts.rs` は例外で、レイヤーの間の上限の時間の関係を、式で検査する。`CLOSE_TIMEOUT` のドキュメントコメントはこの検査を根拠にしている。このテストが失敗した場合は、どの定数が変更されたかを確認する
- 新しいロジックにはテストを追加して、ロジックを意図的に誤った内容に変更すると、テストが失敗することを確認する

## 依存の方向

`src/` のレイヤーは Feature-Sliced Design に従う。import は上のレイヤーから下のレイヤーだけにする。共有する型とロジックは、共有できるレイヤーまで移動する。

```
app → pages → widgets → features → entities → shared
```

`npm run lint` が検査する（`eslint.config.ts` の `no-restricted-imports` と `import-x/no-cycle`）。`src/` の中の import は同じディレクトリのファイルでも `@/` から記載する。相対パスは lint がエラーにする。`import()` と `vi.mock()` に記載するパスは `src/__tests__/aliasSpecifiers.test.ts` が検査する。

## 誤りやすいコード

- `KifuCursor` を作成するのは、`cursorFromPlayer`（`src/entities/kifu/lib/playerCursor.ts`）と、定数の `ROOT_CURSOR` だけである。`tesuuPointer` のプロパティには、`KifuPlayer` が返した値だけを格納して、要求した位置のキー（`cursorKey` が返す値）を格納しない。格納すると、到達していない局面の識別子が `state.cursor` に入り、移動の前後の比較が「移動していない」と誤って判定して、エラーを表示しないで盤が更新されなくなる。要求した位置のキーは `CursorKey` という別の型なので、`tesuuPointer` に格納すると型エラーになる。キャストとスプレッドは `src/__tests__/cursorConstruction.test.ts` が検査する
- `tesuuPointer` は `"7,[{\"te\":3,\"forkIndex\":0}]"` の形式の文字列である。この文字列を構文解析するコードは、リポジトリに1つもない。構文解析が必要になった場合は、`KifuCursor` の `tesuu` と `forkPointers` を使用する。キーを作成するコードでは `cursorKey`（`src/entities/kifu/model/cursor.ts`）を使用する
- 要求した局面に到達したかどうかは、`tesuu` では判定できない。`KifuPlayer` の `goto` は到達できない場合に、エラーを返さないで途中の局面で停止する。存在しない変化を指定した場合は、その指定を無視して、同じ `tesuu` の別の変化に到達する。判定には `reachedCursor`（`src/entities/kifu/lib/playerCursor.ts`）を使用する
- JSX の中の全角の空白は、lint の `no-irregular-whitespace` がエラーにする。`{"　"}` と記載する
- SCSS の寸法は値を直接記載しないで、`src/index.scss` のトークンから選択する。`@use "@/index.scss" as index;` で読み込む。文字サイズのトークンの名前は大きさではなく用途を表す（`$font-hint`、`$font-aux`、`$font-body`）。`src/__tests__/scssScaleCounts.test.ts` が検査するのは一部のプロパティだけなので、テストに合格しても、規則に従っていることにはならない
- `main` には、注釈の機能（`marks`、`file-meta`、`normalizedTree`）は存在しない。マージされていないブランチの識別子を、既存の識別子として参照しない
