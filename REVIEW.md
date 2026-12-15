# レビューの基準

差分をレビューする人と AI が読む。PR の前のレビュー（`/gl-kit:review-and-plan`。重い変更では最後に別の目を1回起こす）も、組み込みの `/code-review` も、この基準で見る。

## 前提

- **別の目として起こされたレビュアー**はファイルを書き換えない。所見を返すのが仕事。渡されるのは差分、仕様のパス、この文書だけで、作った人の会話は受け取らない
- メインが自分で回すとき（`/gl-kit:review-and-plan`）は、この基準と形で所見を出してから直す
- 見るのは**差分の中**。差分が持ち込んでいない既存の問題は Pre-existing として分けて出し、この PR では直させない

## Important（マージ前に直す）

1. **壊れる、データを失う、嘘を表示する**（`docs/rules/decisions.md` の R-DEC-1）
2. **仕様と食い違う**（`docs/spec/` と、渡された仕様・受入条件）
3. **コメントが実装と食い違う。** 「〜だから」と書いてあったら、その条件式がコードのどの行かを指せるか。指せないなら、その理由はもう実装と合っていない。差分で足したコメントは `CONTRIBUTING.md`「コメントの書き方」の5種類に当たるかも見る。当たらないものは、名前・型・検査へ移す直し方を添えて出す
4. このリポジトリで壊れやすい所。差分が触ったときだけ見る
   - Tauri コマンドの中の `unwrap()` / `panic!`（プロセスごと落ちる）。`async fn` の中のブロッキング IO（`spawn_blocking` に逃がす）
   - エンジンのプロセスが死んだ・応答しないときに、GUI が待ち続けないか。タイムアウトの無い待ち
   - ファイルの部分書き込み（一時ファイルと rename になっているか）。棋譜ファイル由来の文字列をそのまま描画・リンク化していないか
   - `await` を跨いだときに、宛先・本文・基準のどれが古くなるか
   - 棋譜の分岐のように同じ手数に複数のノードがある所で、React の `key` が一意か。局面の位置は `KifuCursor` を `cursorFromPlayer` で作り、着いたかは `reachedCursor` で判定しているか
   - 幅1280px以上で、操作できなくなる所（押せないボタン、画面の外に出るモーダル）
   - 一意性の断言（「ここだけ」「N箇所」）が現物の数と合っているか。1つの題材で測った結果を一般則として書いていないか

## OS とやり取りするコードに触れた差分

下の置き場に触れた差分にだけ当てる。当たらない差分では、この節の所見も UTM で見る項目の案も出さず、要約に「OS の問い: 当たらない」と1行書く。
手元の検証は macOS だけを通り、Windows と Linux の振る舞いは CI のテストか、リリースの前の VM でしか見えない。

| 置き場                   | パス                                                                                                                                                                                                |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| パスと名前               | `src-tauri/crates/fs/`、`src-tauri/src/workspace/`、`src-tauri/src/search/read/`、`src-tauri/src/storage/`、`src-tauri/src/ai_library/`、`src-tauri/src/book/open.rs`、`src-tauri/crates/settings/` |
| プロセスの起動           | `src-tauri/src/engine/child.rs`、`launchable.rs`、`setup.rs`（エンジンへ渡すパス）                                                                                                                  |
| メニューとドラッグ       | `src-tauri/src/app_menu.rs`、`src/app/defaultContextMenu.ts`、`src/widgets/file-tree/lib/dnd.ts`                                                                                                    |
| ウィンドウ               | `src/shared/api/window/`、`src-tauri/tauri.conf.json` の `app.windows`                                                                                                                              |
| キー入力                 | `src/shared/lib/keyEvent.ts`、`src-tauri/src/browser_keys.rs`、`src-tauri/crates/settings/src/keybindings.rs`、`isComposing` を足す・消す行                                                         |
| OS の機能を呼ぶ関数      | `src/shared/api/`（ファイルの選択、ファイル管理ソフト、クリップボード）                                                                                                                             |
| capability               | `src-tauri/capabilities/`                                                                                                                                                                           |
| 更新と配布               | `src/entities/updater/`、`src-tauri/crates/settings/src/updater.rs`、`src-tauri/tauri.conf.json` の `bundle` と `plugins.updater`、`.github/workflows/release.yml`                                  |
| WebView ごとの CSS と JS | パスでなく中身で決める。Safari 16.4 より新しい CSS と JS の機能（`docs/PLATFORMS.md`「下限を決めているもの」）、`-webkit-` の接頭辞を足す・消す行                                                   |

触れた置き場の問いを当てる。

| 問い                                                                                                                                                                        | 起きやすい OS       | 機械で見えるか                                                                        |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------- |
| 画面へ渡すパスと比べるパスが同じ綴りか（`\\?\`、subst とネットワークのドライブ、`/private/var`、分解した仮名）                                                              | Windows、macOS      | 見える。名前とパスの見本帳（`test_support::names`）に足せば3つの OS の CI で流れる    |
| 名前が扱えるか（UTF-8 でないバイト列、大文字と小文字だけ違う名前、予約の名前、末尾の点と空白、255バイトを超える名前）。`to_string_lossy` で別の名前が同じ文字列にならないか | 全部                | 見える。同上                                                                          |
| 置き換え（rename）が断られないか（symlink、ほかのアプリが開いている棋譜、同じ棋譜への同時の保存）                                                                           | Windows             | 見える。`src-tauri/crates/fs/src/write.rs` のテストと見本帳                           |
| 監視が拾えるか（inotify の上限、知らせのパスの綴り）                                                                                                                        | Linux、全部         | 綴りは見える（`watch_name_samples_tests.rs`）。上限とネットワークのフォルダは見えない |
| 子のプロセスが OS の窓を出さないか、残らないか（コンソールの窓、要る DLL が無いときのダイアログ、親が落ちたときの子）。エンジンへ渡すパスに日本語と空白があっても読めるか   | Windows             | 見えない                                                                              |
| 右クリックのメニュー、OS やツリーからのドラッグ                                                                                                                             | Windows、Linux      | 見えない                                                                              |
| 最大化・スナップ・閉じる前の確認                                                                                                                                            | Windows、Linux      | 見えない                                                                              |
| キー操作と日本語入力（WebView2 が先に取るキー、変換を確定した直後の Esc）                                                                                                   | Windows、Linux      | 見えない                                                                              |
| 新しく呼ぶコマンドとプラグインが capability で許されているか                                                                                                                | 全部                | 一部。`src/__tests__/openerCapability.test.ts` は opener だけを見る                   |
| 更新の確認と適用、隔離の属性と Gatekeeper                                                                                                                                   | Windows、macOS      | 見えない                                                                              |
| 古い WebView（macOS 11・12 の Safari 16.4、WebKitGTK）で効くか                                                                                                              | macOS 11・12、Linux | 見えない                                                                              |

出し方:

- 機械で見える問いで漏れを見つけたら、Important か Pre-existing の所見にし、「機械にできるか」に見本帳かテストへの足し方を書く
- 機械で見えない問いに当たったら、所見とは別に `## UTM で見る項目の案` を出す。`docs/RELEASE.md`「次のリリースの前に UTM で見る項目」の行の形で書き、作者がその PR で足す。所見ではないので、直すまでマージを止めない
- 当たった問いが無いときは「OS の問い: 置き場に触れたが、当たる問いなし」と書く

## 見ないもの

- 整形、import の順、lint・型・ラチェット（`src/__tests__/`、`src-tauri/tests/`）が落とすもの。範囲に関係するラチェットを先に読み、機械が見ている所見は出さない
- 好み、代案を出すだけの指摘、見た目や整理だけの指摘
- パス: `docs/archive/`、`research/`、`THIRD-PARTY-NOTICES.md`、`design-system/` の生成物

## 出し方

先頭に要約を置く。

```markdown
## レビュー結果（1周目 / 2）

判定: Important あり | Important なし | 未完了
Important 2 / Pre-existing 1 / Nit 1。出していないもの: 根拠を書けない指摘 3件
```

0件なら判定を「Important なし」とし、「問題なし」と明記する。途中で止まったら「未完了」と書き、「問題なし」と混同しない。

続けて、Important、Pre-existing、Nit の順に1件ずつ書く。

```markdown
### Important

1. **60字以内の題** `path/to/file.ts:123`
   - 起きること: <入力・条件> のとき <結果>
   - 根拠: 再現した | コードを追った。<確認の方法>（参照: `path:line`）
   - 直し方: <1〜2文>
   - 同じ種類の箇所: `path:line`, …（無ければ省く）
   - 機械にできるか: <lint・型・テスト・ラチェットの案> | 不可
   - ルール: <`docs/rules/` の ID。当たらなければ省く>
```

- 必ず `ファイル:行` を書く。読んでいないファイルについて書かない
- 根拠を書けない指摘（確信度80未満）は出さず、件数だけを要約に書く
- 1行ずつでなく、**不具合の種類でまとめる**。同じ種類の箇所は1件にして位置を並べる
- Nit は最大3件。見た目・整理だけのものは Nit にも入れない
- 最後に `## 見ていない範囲` を置き、正直に並べる。「全部見た」と書かない

## 収束

- 1周目は差分の全体を見る。2周目は**1周目の後に直した差分だけ**を見る
- 前の周で出した指摘を、もう一度出さない
- **2周で止める。** 2周目にも Important が残るか新しく出たら、3周目を回さず、「方針を見直すか」を人への確認事項にする。LLM のレビューは0件に収束しない（実測は最長46ラウンド。`.claude/knowledge/mechanization-backlog.md`）

## 確認の仕方

所見を推測にしないために、テストを走らせたり変異を当てたりしてよい。**ただし作業ツリーを書き換えない。** 並走する別のレビューの実測を汚す。

```bash
RV=$(mktemp -d) && git archive HEAD | tar -x -C "$RV"
ln -s "$PWD/node_modules" "$RV/node_modules"
cd "$RV" && ./node_modules/.bin/vitest run <path>
```

- 宛先は必ず `mktemp -d` の使い捨てにする。固定の名前にすると、並走するレビューどうしが同じ場所を取り合い、2回目の `ln -s` が作業ツリーの `node_modules` の中にリンクを作る
- 赤を報告する前に `git status --porcelain` を1回見る。汚れていたら、その赤は自分の変異の結果ではない。`node_modules` は `git status` に出ないので別に見る
- `throw` を挟んで「全部緑なら踏んでいない」と読まない。呼び出し側に `catch` があると成り立たない。観測はログで取る
- 自分が触っていないファイルが汚れていたら、戻さずに報告に書く
- テストが通ることを「安全」の根拠にしない。`src-tauri/tests/` の大半はソースを走査するラチェットで、振る舞いを見ていない
