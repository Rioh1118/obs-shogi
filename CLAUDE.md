# obs-shogi

Tauri v2 デスクトップアプリ（React 19 + TypeScript + SCSS / Rust）。将棋の棋譜研究環境。

## 検証（変更後に必ず実行）

```bash
npm run verify          # tsc -b + lint + vitest + check:deadcode + check:notices
npm run verify:rust     # cargo fmt + clippy + test + check:rustdoc-warnings
npm run test:hooks      # 検証ゲート自身の検査。verify には入っていない
npm run verify:ds       # デザインシステム（design-system/）の ds:check。初回は design-system で npm ci
npm run verify:screens  # 画面を触ったとき。全画面を見本データで撮り、はみ出し・入れ子・比を数える
```

`git commit` は `.claude/hooks/verify-gate.sh` が横取りし、変更ファイルの種類に応じて上を走らせる。
落ちればコミットが止まる。**止まったら直す。飛ばさない。** 打ち方の制約はゲートのエラー文が説明する。
**verify を通してから `git commit` する。** ゲートで止まると lint-staged が作業ツリーを戻し、直前の編集が消える。
`npm run verify` はビルドを含まないので、SCSS を触ったら `npm run build` も通す。

判定の全体は `docs/state-transitions/verify-gate-decision.md`、パスと種類の対応は `gate_kinds_for_path` が持つ。ここに写さない。

作業を「完了」と報告する前に該当する方を必ず通すこと。通していないなら「未検証」と明示すること。

## 実装

**コードを変更する前に `/gl-kit:implement` を読む。** 刻み方、レビューの厚さ、途中で見つけた既存の問題の扱い、PR までの順序がある。新しい機能や標準化の仕様を起こすときは `/gl-kit:intake` から始める。
このリポジトリで足すこと:

- 重さの表の「共有の部品」には、`shared/` と `entities/` に触る変更と、レイヤをまたぐ import の増減を数える
- 範囲の外で見つけた問題は、6週間以内に着手するなら Issue（`/write-issue`）、それ以外は `docs/IDEAS.md` に1行（`docs/OPERATING-MODEL.md` §2）
- PR の前に `/organize-commits` でコミットを組み直す
- 見た目が変わる PR は、前後の画面を `pr-screenshots` ブランチの `pr-<番号>/` に置き、`raw.githubusercontent.com` の URL で本文に埋め込む（push なので許可を取る）
- 見た目を変えない PR は、そう書き、main と全画面を撮り比べた結果（`ds:screens` の画素の一致）を添える。main の側も同じチェックアウトで撮る（worktree に `node_modules` をリンクすると Vite が字体を配らず、全画面が違って見える）
- 主チェックアウトで起動したセッションが worktree に入っても、skill は起動した場所の版が読まれる。そのとき `.claude/skills/` を直したブランチのレビューには、効かせたい規約をプロンプトに本文ごと書く
- `gh pr edit --body` は黙って失敗する。`gh api -X PATCH repos/OWNER/REPO/pulls/N -F body=@file` を使う

**レビューの基準と出力の形は `REVIEW.md`。** 回し方は `/gl-kit:review-and-plan`。2周で止め、成果は直した指摘の数ではなく増えた機械の数で数える。
**機械化できる所見は、機械にしてから閉じる。** two-strikes を数えるのは `.claude/knowledge/mechanization-backlog.md`。
「1件目だから足さない」を、表を見ずに書かない。

**設計の判断は `docs/rules/`、語は `CONTEXT.md` に揃える。** 開発の語（テスト、ブランチ、スレッド）は日本語の公式文書の語を使い、訳語や比喩に置き換えない（`CONTEXT.md` の冒頭）。

**判断点で人に聞かず `/gl-kit:decide` で決める。** 止まって聞く条件は `docs/rules/decisions.md` にあるものだけ。
利用者の確認は最後の PR の差分で行う。決めたことのうち見てほしいものは、PR を作るときの本文の確認事項に入れる。

**Issue を読み書きする前に `docs/issue-guidelines.md` を読む。**

**画面に触る前に `docs/spec/` を読む。** 画面ごとに「いま何ができて、何ができないか」が
書いてある。触った画面の仕様が現物と違うようになったら、同じ PR で直す。

**UI・SCSS・画面の文言を作る／直す前に `obs-shogi-design-system` スキルを使う。** 正本は `design-system/`。
段階の切り方・色の選び方・ホバーの向き・重なりの順は既に決まっているので、**その場で決め直さない。**
値は `src/index.scss` の名前から選び、足りないものは作らずに DS へ足す。

## コメント

**コメントは最後の手段。** 自分たちのコードの分かりにくさは、名前・型・作り直しで直す。
残してよいのは `CONTRIBUTING.md`「コメントの書き方」の5種類だけで、迷ったら消す。規則の正本はそこ。

## テストの現状（誇張しないこと）

TS の件数は `npm run test` の末尾で取る。Rust は末尾では取れない
（`cargo test` は総計を印字せず、末尾は doc-test の `0 passed`）。`test_count_minimum.rs` の `EXPECTED_MIN` は本数の下限で、現在値ではない。

**厚さは領域によって全く違う。** 対局の状態機械（`engine/game/`）は変異を当てて埋めてあるが、
**実プロセスを要する経路は1つも固定されていない。** `src-tauri/tests/` の大半はソースを走査するテストで、振る舞いは見ていない。
例外の `engine_timeouts.rs` は、レイヤを跨ぐ上限どうしの関係を式で固定している。`CLOSE_TIMEOUT` の doc はその保証を
根拠にしているので、赤くなったら「走査の都合」と読まず、どちらの定数が動いたのかを見ること。

**`cargo test` の green は「Rust が壊れていない」を意味しない。** 「テストが通ったので安全」と書かない。
新規ロジックにはテストを足し、**変異を当てて落ちることを確認する**（落ちないなら、そのテストは別の理由で通っている）。

## 依存の方向（`src/`）

レイヤは Feature-Sliced Design。import は**下向きだけ**で、共有したい型やロジックは共有できる位置まで**下げる**。

```
app → pages → widgets → features → entities → shared
```

`npm run lint` が強制する（`eslint.config.ts` の `no-restricted-imports`、`import-x/no-cycle`）。
**`src/` の中の import は、同じディレクトリでも `@/` から書く。** 相対パスは lint が落とす（`import()` と `vi.mock()` は `aliasSpecifiers`）。例外は Node が直に読む `src/__tests__/devTerms.ts` だけ。

## 既知の落とし穴

- **`KifuCursor` を作る口は `cursorFromPlayer`（`entities/kifu/lib/playerCursor.ts`）と定数の `ROOT_CURSOR` だけ。** `tesuuPointer` の欄に入れてよいのは再生器が返した**観測値**で、要求の鍵（`cursorKey`）を入れない。入れると着けもしない局面の識別子が `state.cursor` に入り、移動前後の比較が「動いていない」と誤判定して**盤が止まるのにエラーも出ない**。要求の鍵は `CursorKey` という別の型なので、観測の欄に入れると tsc が落とす。キャストとスプレッドは `src/__tests__/cursorConstruction.test.ts` が見る
- `tesuuPointer` は `"7,[{\"te\":3,\"forkIndex\":0}]"` 形式。**解く経路はリポジトリに1つも無い。** 分解したくなったら、それは `KifuCursor` の `tesuu` / `forkPointers` を直接見るべき合図。鍵を組む側は `cursorKey`（`entities/kifu/model/cursor.ts`）に寄せる。正規化を通すのはこれだけで、整形だけを担う `formatPointer` は同ファイルの非公開
- **要求した局面に着いたかは `tesuu` では判定できない。** `goto` は届かなければ黙って止まり、実在しない変化は黙って捨てて同じ `tesuu` の別の線に着く。突き合わせは `reachedCursor`（`entities/kifu/lib/playerCursor.ts`）を通す
- JSX 内の全角スペースは `no-irregular-whitespace` で lint エラーになる → `{"　"}` で囲む
- SCSS トークンは `@use "@/index.scss" as index;` で読み込む
- SCSS の寸法は直値を書かず `src/index.scss` のトークンから選ぶ。**文字サイズはサイズ名でなく用途名**
  （`$font-hint` / `$font-aux` / `$font-body` …）。`scssScaleCounts` が見るのは
  **スケールに載るプロパティだけ**（`src/__tests__/scssScale.ts`）。`min-height` などは素通りするので、
  緑で通ったことを「規約に沿っている」と読まない
- **手元の検証は macOS だけを通る。** Windows でだけ効く経路（`#[cfg(windows)]`、Unix にしかない台本のエンジンを使うテスト、CI の設定の回避策）は CI の `Tests on Windows` で初めて落ちる。テストのモジュールは手本（`mate_search.rs` など）の `cfg` に倣い、台本のエンジンを使うなら `#[cfg(test)]` の前に `#[cfg(unix)]` を置く（`script_engine_is_unix_only.rs` が見る）
- `main` に注釈機能（marks / file-meta / normalizedTree）は**存在しない**。未マージブランチの識別子を既存として参照しないこと

## 進め方

- コミットは `<type>: <description>`（type: feat/fix/refactor/docs/test/chore/perf/ci）
- 同じ失敗を2回するまでルールを足さない。1回目は**ルールではなくテスト**を書く
