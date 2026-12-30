# レビューの基準

差分をレビューする人と AI が読む。PR を作成する前のレビュー（`/gl-kit-code:review-and-fix`）と、組み込みの `/code-review` は、この基準を使用する。変更のリスクが高い場合は、最後に、作業の会話を読んでいないサブエージェント1つにレビューを依頼する。

## 前提

- 作業の会話を読んでいないレビュアーは、ファイルを変更しないで、指摘を報告する。レビュアーが受け取るのは、差分、仕様書のパス、この文書だけである
- メインのエージェントがレビューする場合は、この基準と形式で指摘を記載してから、修正する
- 対象は差分の中のコードである。差分が追加していない既存の問題は、Pre-existing として分けて報告する。この PR では修正しない

## Important（マージの前に修正する）

1. 動作が誤る、データを失う、事実と異なる内容を表示する
2. 仕様と一致しない（`docs/spec/` と、渡された仕様と受入条件）
3. コメントが実装と一致しない。コメントが「〜のため」と記載している場合は、その条件がコードのどの行にあるかを確認する。行を示せない場合は、その理由は実装と一致していない。差分が追加したコメントが、`CONTRIBUTING.md` の「作成してよいコメント」の5種類に該当するかも確認する。該当しないコメントは修正の方法（名前、型、検査のどれに移すか）を付けて報告する
4. このリポジトリで不具合になりやすい箇所。差分が変更した場合だけ確認する
   - Tauri コマンドの中の `unwrap()` と `panic!`（アプリのプロセスも終了する）。`async fn` の中の、ブロックする入出力（`spawn_blocking` を使用する）
   - エンジンのプロセスが終了した場合と、応答しない場合に、画面が待機し続けないか。上限の時間がない待機
   - ファイルの一部だけが書き込まれる可能性（一時ファイルに書き込んでから rename しているか）。棋譜のファイルから読み取った文字列を、そのまま描画またはリンクにしていないか
   - `await` の後に、結果を渡す先、結果の内容、比較の基準にした値のどれが古くなるか
   - 棋譜の分岐のように、同じ手数に複数のノードがある箇所で、React の `key` が一意か。局面の位置は `cursorFromPlayer` で `KifuCursor` を作成して、到達したかどうかを `reachedCursor` で判定しているか
   - 幅が 1280px 以上のウィンドウで、操作できなくなる箇所（押せないボタン、ウィンドウの外部に表示されるモーダル）
   - 「ここだけ」「N か所」のような数についての記述が、実際の数と一致しているか。1つの例で測定した結果を、一般の規則として記載していないか

## OS に依存するコードを変更した差分

次のコードを変更した差分だけに適用する。該当しない差分では、この節の指摘も、UTM で確認する項目の案も記載しないで、要約に「OS の確認: 該当しない」と1行を記載する。手元の検証は macOS だけで実行される。Windows と Linux での動作は、CI のテスト、またはリリースの前の仮想マシンでの確認でだけ分かる。

- パスと名前: `src-tauri/crates/fs/`、`src-tauri/src/workspace/`、`src-tauri/src/kifu/`、`src-tauri/src/search/read/`、`src-tauri/src/search/scan.rs`、`src-tauri/src/search/catalog.rs`、`src-tauri/src/storage/`、`src-tauri/src/engine_files/`、`src-tauri/src/book/open.rs`、`src-tauri/crates/settings/`
- プロセスの起動: `src-tauri/src/engine/process.rs`、`src-tauri/src/engine/launchable.rs`、`src-tauri/src/engine/ascii_path.rs`（エンジンに渡すパス）
- メニューとドラッグ: `src-tauri/src/app_menu.rs`、`src/app/defaultContextMenu.ts`、`src/widgets/file-tree/lib/dnd.ts`
- ウィンドウ: `src/shared/api/window/`、`src-tauri/tauri.conf.json` の `app.windows`
- キーの入力: `src/shared/lib/keyEvent.ts`、`src-tauri/src/browser_keys.rs`、`src-tauri/crates/settings/src/keybindings.rs`、`isComposing` を追加または削除する行
- OS の機能を呼び出す関数: `src/shared/api/`（ファイルの選択、ファイル管理のアプリ、クリップボード）
- capability: `src-tauri/capabilities/`
- 更新と配布: `src/entities/updater/`、`src-tauri/crates/settings/src/updater.rs`、`src-tauri/tauri.conf.json` の `bundle` と `plugins.updater`、`.github/workflows/release.yml`
- WebView ごとの CSS と JavaScript: パスではなく、内容で判定する。Safari 16.4 より新しい CSS と JavaScript の機能（WebView のバージョンの下限は `docs/PLATFORMS.md` に記載している）、`-webkit-` の接頭辞を追加または削除する行

変更したコードに対応する項目を確認する。項目ごとに、発生しやすい OS と、自動検査で検出できるかどうかを記載している。

- 画面に渡すパスと、比較するパスが、同じ表記であるか（`\\?\`、subst のドライブとネットワークのドライブ、`/private/var`、分解された仮名）。発生しやすい OS: Windows、macOS。`\\?\` と分解された仮名は自動検査で検出できる（名前とパスのフィクスチャ `test_support::names` に追加すると、3つの OS の CI で実行される）。subst のドライブとネットワークのドライブは、検出できない
- 名前を処理できるか（UTF-8 ではないバイト列、大文字と小文字だけが異なる名前、予約された名前、末尾の点と空白、255バイトを超える名前）。`to_string_lossy` で、別の名前が同じ文字列にならないか。発生しやすい OS: 全部。自動検査で検出できる（`test_support::names`）
- 置き換え（rename）が拒否されないか（シンボリックリンク、他のアプリが開いている棋譜、同じ棋譜への同時の保存）。発生しやすい OS: Windows。自動検査で検出できる（`src-tauri/crates/fs/src/write.rs` のテストと、`test_support::names`）
- ファイルの監視が変更を検出できるか（inotify の上限、通知されるパスの表記）。発生しやすい OS: Linux、全部。パスの表記は検出できる（`src-tauri/src/workspace/watch_name_samples_tests.rs`）。inotify の上限とネットワークのフォルダは、検出できない
- 子プロセスが OS のウィンドウを表示しないか、終了しないで残らないか（コンソールのウィンドウ、必要な DLL がない場合のダイアログ、親のプロセスが異常終了した場合の子プロセス）。エンジンに渡すパスに、日本語と空白があっても読み取れるか。発生しやすい OS: Windows。自動検査では検出できない
- 右クリックのメニュー、OS とツリーからのドラッグ。発生しやすい OS: Windows、Linux。自動検査では検出できない
- 最大化、スナップ、閉じる前の確認。発生しやすい OS: Windows、Linux。自動検査では検出できない
- キーの操作と日本語の入力（WebView2 が先に処理するキー、変換を確定した直後の Esc）。発生しやすい OS: Windows、Linux。自動検査では検出できない
- 新しく呼び出すコマンドとプラグインを、capability が許可しているか。発生しやすい OS: 全部。一部を検出できる（`src/__tests__/openerCapability.test.ts` は opener だけを検査する）
- 更新の確認と適用、隔離の属性と Gatekeeper。発生しやすい OS: Windows、macOS。自動検査では検出できない
- 旧い WebView（macOS 11 と 12 の Safari 16.4、WebKitGTK）で動作するか。発生しやすい OS: macOS 11 と 12、Linux。自動検査では検出できない

報告の方法は次のとおりである。

- 自動検査で検出できる項目で漏れを見つけた場合は、Important または Pre-existing の指摘にする。「自動検査にできるか」に、フィクスチャまたはテストに追加する方法を記載する
- 自動検査で検出できない項目に該当した場合は、指摘とは別に `## UTM で確認する項目の案` を記載する。`docs/RELEASE.md` の、リリースの前に UTM で確認する項目の一覧の形式で記載して、PR の作成者がその PR で追加する。指摘ではないので、修正を待たないでマージできる
- 該当する項目がない場合は、「OS の確認: 対象のコードを変更したが、該当する項目はない」と記載する

## 対象外

- 整形、import の順序、lint、型検査、ソースコードを検査するテスト（`src/__tests__/`、`src-tauri/tests/`）が検出する問題。変更の範囲に関係する、ソースコードを検査するテストを先に読んで、自動検査が検出する問題は報告しない
- 好みの問題、代わりの案を提示するだけの指摘、見た目と整理だけの指摘
- パス: `research/`、`THIRD-PARTY-NOTICES.md`、`design-system/` の生成物

## 報告の形式

冒頭に要約を記載する。

```markdown
## レビューの結果（1回目 / 2）

判定: Important あり | Important なし | 未完了
Important 2 / Pre-existing 1 / Nit 1。報告しなかった指摘: 根拠を記載できない指摘 3件
```

指摘が0件の場合は、判定を「Important なし」にして、「問題なし」と明記する。途中で停止した場合は「未完了」と記載して、「問題なし」と区別する。

続けて、Important、Pre-existing、Nit の順に、1件ずつ記載する。

```markdown
### Important

1. **60字以内の題** `path/to/file.ts:123`
   - 発生する事象: <入力と条件> の場合に <結果>
   - 根拠: 再現した | コードを読んで確認した。<確認の方法>（参照: `path:line`）
   - 修正の方法: <1〜2文>
   - 同じ種類の箇所: `path:line`, …（ない場合は省略する）
   - 自動検査にできるか: <lint、型、テスト、ソースコードを検査するテストの案> | できない
   - 規則: <`docs/rules/` の該当する規則の文。該当する規則がない場合は省略する>
```

- 必ず `ファイル:行` を記載する。読んでいないファイルについて記載しない
- 根拠を記載できない指摘（確信度80未満）は報告しないで、件数だけを要約に記載する
- 1行ごとではなく、不具合の種類でまとめる。同じ種類の箇所は1件にして、位置を列挙する
- Nit は3件までにする。見た目と整理だけの指摘は、Nit にも含めない
- 最後に `## 確認していない範囲` を記載する。「全部を確認した」と記載しない

## レビューの回数

- 1回目は差分の全体をレビューする。2回目は1回目の後に修正した差分だけをレビューする
- 前の回に報告した指摘を、もう一度報告しない
- 2回で終了する。2回目にも Important が残った場合と、新しい Important が見つかった場合は、3回目を実行しないで、「方針を見直すかどうか」を人への確認事項にする。LLM のレビューは、指摘が0件になるまで繰り返しても終了しない（測定した最長は46回。`.claude/knowledge/mechanization-backlog.md`）

## 指摘を確認する方法

指摘を推測にしないために、テストを実行してよい。コードを意図的に誤った内容に変更して、テストが失敗するかどうかを確認してもよい。ただし、作業ツリーを変更しない。並行して実行している別のレビューの測定に影響するためである。

```bash
RV=$(mktemp -d) && git archive HEAD | tar -x -C "$RV"
ln -s "$PWD/node_modules" "$RV/node_modules"
cd "$RV" && ./node_modules/.bin/vitest run <path>
```

- 展開する先は必ず `mktemp -d` で作成した一時ディレクトリにする。固定の名前にすると、並行するレビューが同じ場所を使用して、2回目の `ln -s` が作業ツリーの `node_modules` の中にリンクを作成する
- テストの失敗を報告する前に、`git status --porcelain` を1回確認する。作業ツリーが変更されている場合は、その失敗は、自分が加えた変更の結果ではない。`node_modules` は `git status` に表示されないので、別に確認する
- `throw` を挿入して、「全部のテストが合格した場合は、その行は実行されていない」と判断しない。呼び出し側に `catch` があると成立しない。実行されたかどうかはログで観測する
- 自分が変更していないファイルが変更されていた場合は、元に戻さないで、報告に記載する
- テストの合格を「安全である」の根拠にしない。`src-tauri/tests/` のテストの大部分はソースコードを検査するテストで、動作を検査しない
