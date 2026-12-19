# oxshogi への移行の手順

obs-shogi の将棋のライブラリ（Rust の converter・`shogi_core`・`usi`・`kifu-text`、フロントの tsshogi・json-kifu-format・shogi.js）を oxshogi へ移す間の、作業の手順の正本。全体の Issue は #888。

**この文書は移行の間だけ置く。** 最後の周が main に入り、#885 が閉じたら消す（[この文書を消すとき](#この文書を消すとき)）。

移行用のブランチで作業する人は、上から順に読めば足りる。

| 知りたいこと                                  | 節                                                          |
| --------------------------------------------- | ----------------------------------------------------------- |
| いまどの周か、次に何を切るか                  | [周と順](#周と順)                                           |
| 移行用のブランチをどう切るか                  | [移行用のブランチを切る](#移行用のブランチを切る)           |
| 子の PR をどこへ出すか                        | [子の PR](#子の-pr)                                         |
| main をどう取り込むか                         | [main の取り込み](#main-の取り込み)                         |
| 配布物で確認する版をどう作るか                | [pre-release の作り方](#pre-release-の作り方)               |
| いつ main に入れてよいか                      | [main に入れる条件](#main-に入れる条件)                     |
| 壊れたときにどう戻すか                        | [戻し方](#戻し方)                                           |
| 何を比べ、何を人が触るか                      | [移行の確認](#移行の確認)                                   |
| どの違いを受け入れたか                        | [受け入れる違いの一覧](#受け入れる違いの一覧)               |
| obs-shogi の機能が oxshogi のどの関数になるか | [機能と oxshogi の関数の対応](#機能と-oxshogi-の関数の対応) |

## 周と順

移行は、main に直接入れる下ごしらえ（0 周）と、移行用のブランチで行う3つの周に分ける。

| 周                    | 親の Issue | ブランチ                | 中身                                                                                                                                    | 始めてよい条件                                                                                                                                                     | main に入れる Issue |
| --------------------- | ---------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------- |
| 0 周                  | #954       | 無し（main へ直接）     | CI と文書（#946）、比べる道具（#947）、フロントの値の型（#948）、画面が provider の値を読む形（#949）、木を組むテストの組み直し（#950） | いつでも                                                                                                                                                           | —                   |
| 周1 エンジンと定跡    | #955       | `migration/engine-book` | #886 エンジン、#887 定跡                                                                                                                | #946・#947 が main にある                                                                                                                                          | #951                |
| 周2 Rust の棋譜と索引 | #956       | `migration/kifu-rust`   | #881 読み書き、#884 索引                                                                                                                | 周1 が main に入った（安定版は待たない。下の注）。JKF の読み手が三枚落ち・五枚落ち・左五枚落ちを読むこと（oxshogi#146）は、周1 で上げた oxshogi 0.2.0 に入っている | #952                |
| 周3 フロント          | #957       | `migration/kifu-front`  | #882 開く → #883 編集と保存 → #885 3つのライブラリを外す                                                                                | 周2 が main に入った（安定版は待たない）。0 周の #948〜#950 が main にある                                                                                         | #953                |

- **周は時間でも重ねない。** 次の周のブランチは、前の周が main に入った後の main から切る。前の周のブランチからは切らない。重ねると、両方の周が oxshogi の依存・`src-tauri/Cargo.lock`・`THIRD-PARTY-NOTICES.md` を足して衝突し、pre-release の版の番号もぶつかる
- **安定版を出す時を、周を main に入れる時と切り離す**（2026-12-14 に決めた）。周を main に入れても、すぐには安定版を出さない。いつ出すかは利用者が決め、出すまでに main に入った周を全部載せて出す。次の周は、前の周が main に入ったら始めてよい。出した後に1つの周だけを戻すことはできないので、壊れていると分かったら、まとめて revert するか直しを入れる（[戻し方](#戻し方)の表の最後の行）
- oxshogi は周1 で `=0.2.0` に上げた（crates.io と npm）。oxshogi#146（三枚落ち・五枚落ち・左五枚落ちの手合割）は 0.2.0 に入っている。周2 の後に `=0.2.1` に上げた（棋譜の読み書きと合法手の一覧を速くした版。書く本文は変わらない）。周3 の後に `=0.2.2` に上げた（棋譜を読む所・メモリ・定跡 DB を読む所・WASM の手を受ける関数を速くした版。書く本文は変わらない）。その後 `=0.2.3` に上げた（エンジンへ送る行・定跡の引き方・WASM の値の返し方を速くし、準備の間に溜める `info string` に上限を付けた版。書く本文は変わらない）。その後 `=0.3.0` に上げた（三枚落ち・五枚落ち・左五枚落ち・左七枚落ち・右七枚落ちを、`OTHER` と局面でなく手合割の語で書く版。**書く本文が変わる。** 0.2.2・0.2.3 の読み手は語から同じ開始局面を組むので v0.5.x（`=0.2.2`）では開ける。tsshogi は KIF・KI2 の5種の語を平手と読み、JKF の5種の語を読めないので、v0.4.x では平手の局面で開くか開けない）
- 前の周を待つ間は、0 周を進める。0 周は振る舞いを変えない変更だけで、普段どおり main へ PR を出す
- 0 周の #948〜#950 は周1・周2 と並べて進めてよい。周3 を切る前に全部を main に入れる
- それでも周が重なってしまったら、後の周のブランチを、前の周が入った後の main から切り直し、後の周の子の変更を子の PR で入れ直す

フロントと Rust がつながるのは次の3つだけ。周ごとにどれを固定するかが決まっているので、片側を替えてももう片側は動かない。

| 受け渡し                                                                                 | 向き            | 形                                          | 周1      | 周2                                                   | 周3                                                                                    |
| ---------------------------------------------------------------------------------------- | --------------- | ------------------------------------------- | -------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 保存・新規作成・取り込み（`write_kifu_to_file`・`create_kifu_file`・`import_kifu_file`） | フロント → Rust | JKF の JSON                                 | 触らない | JSON の形を固定し、受ける型だけ oxshogi の JKF にする | #883 で文字列を受けるコマンドを足す。JKF を受ける方は #885 で送る側が0になってから消す |
| 棋譜を開く                                                                               | Rust → フロント | ファイルの本文の文字列                      | 触らない | 形を固定                                              | 形を固定し、読み手だけ tsshogi から oxshogi にする                                     |
| 局面検索の結果                                                                           | Rust → フロント | 棋譜のパスと位置（`tesuu`・`forkPointers`） | 触らない | 形を固定し、作り方だけ oxshogi にする                 | 形を固定し、解く側だけ oxshogi にする                                                  |

## 移行用のブランチを切る

周を始める人（移行用のブランチの持ち主）が行う。

1. **[周と順](#周と順)の表の「始めてよい条件」がそろっていることを見る。** 周1 には前の周が無いので、#946・#947 が main にあることだけを見る
2. **移行用のブランチ向けの ruleset があることを見る**（`gh api repos/Rioh1118/obs-shogi/rulesets --jq '.[].name'` に `migration` がある）。無ければ、周1 を切る前に作る。中身は次のとおり
   - 対象: `migration/**`
   - force push の禁止
   - PR を必須にする（承認は0人、マージは squash だけ）。Repository admin はいつでも迂回できる（`bypass_mode: always`。main の取り込みを直接 push するのに要る）
   - 必須のチェック `CI passed`（`ci.yml` の全部の job を束ねる job。main の必須のチェックに無い `Tests on Windows` と `Design system (ds:check)` も入る）。`do_not_enforce_on_create: true` を付ける（付けないと、迂回できない人がブランチを作れない見込み）
   - 削除の禁止は入れない。入れると、main へ squash した後の自動の削除が効かない

   次の JSON をリポジトリの外のファイル（例 `/tmp/migration-ruleset.json`。作業コピーに置くと誤ってコミットしうる）に置き、`gh api -X POST repos/Rioh1118/obs-shogi/rulesets --input /tmp/migration-ruleset.json` で作る。`integration_id` の `15368` は GitHub Actions（main の必須のチェックと同じ値）

   ```json
   {
     "name": "migration",
     "target": "branch",
     "enforcement": "active",
     "conditions": { "ref_name": { "include": ["refs/heads/migration/**"], "exclude": [] } },
     "bypass_actors": [{ "actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "always" }],
     "rules": [
       { "type": "non_fast_forward" },
       {
         "type": "pull_request",
         "parameters": {
           "allowed_merge_methods": ["squash"],
           "dismiss_stale_reviews_on_push": false,
           "require_code_owner_review": false,
           "require_last_push_approval": false,
           "required_approving_review_count": 0,
           "required_review_thread_resolution": false
         }
       },
       {
         "type": "required_status_checks",
         "parameters": {
           "do_not_enforce_on_create": true,
           "strict_required_status_checks_policy": false,
           "required_status_checks": [{ "context": "CI passed", "integration_id": 15368 }]
         }
       }
     ]
   }
   ```

3. main から切って push する

   ```bash
   git fetch origin
   git switch -c migration/<周の名前> origin/main
   git push -u origin migration/<周の名前>
   ```

4. 周の親の Issue（#955 など）に、切った commit の SHA（`git rev-parse origin/main`）をコメントで1行書く。周の記録は全部、親の Issue のコメントに書く（本文は変えない）

移行用のブランチの CI は、子の PR（`pull_request`）と、移行用のブランチへの push の両方で走る。push の CI は `ci.yml` の `on.push.branches` の `migration/**` による。`paths-ignore` があるので、Markdown と `docs/` だけを変えた push では走らない。

## 子の PR

| もの         | 切る元               | 名前                                | 出す先           | 入れ方 |
| ------------ | -------------------- | ----------------------------------- | ---------------- | ------ |
| 子のブランチ | 移行用のブランチの先 | `issue-<番号>/<説明>`（普段と同じ） | 移行用のブランチ | squash |

```bash
git fetch origin
git switch --no-track -c issue-886/oxshogi-usi origin/migration/engine-book
# 作業して commit した後
git push -u origin HEAD
gh pr create --base migration/engine-book
```

- PR の base は移行用のブランチにする。main にしない
- `--no-track` を付けるのは、子のブランチの上流を移行用のブランチにしないため。上流が移行用のブランチだと、素の `git push` が移行用のブランチへ直接入りうる（Repository admin は ruleset を迂回できるので止まらない）
- 移行用のブランチが進んだら（ほかの子が入った、main を取り込んだ）、子のブランチへ `git merge origin/migration/<周の名前>` で取り込む。lock と `THIRD-PARTY-NOTICES.md` の衝突は、[main の取り込み](#main-の取り込み)と同じく作り直す
- 移行用のブランチへ main の取り込みを push した直後は、その push の CI が終わるまで子の PR を入れない。同じブランチへの新しい push は、走っている CI を取り消す（`ci.yml` の `concurrency`）
- 未マージの他の子のブランチから切らない（普段と同じ）
- **子の PR の `Closes #N` では Issue は閉じない。** GitHub は既定のブランチへのマージでだけ Issue を閉じる。閉じる Issue は、移行用のブランチを main へ入れる PR の本文にまとめて書く
- 移行用のブランチに直接 commit してよいのは、main の取り込みだけ。ほかの変更は、revert の後の入れ直しも含めて、全部子の PR を通す
- 検証は普段と同じ（`npm run verify`、`npm run verify:rust`）。子の PR でも CI が走る
- **子の PR は ruleset の迂回で入れない。** `CI passed` が緑になってから squash で入れる。迂回は main の取り込みの push のためだけに置いてある
- PR の前にコミットを組み直す（`/organize-commits`）ときや、差分を読む道具（レビュー、PR の本文の下書き）を使うときは、基点を `origin/migration/<周の名前>` にする。既定の `origin/main` のままだと、移行用のブランチの commit まで範囲に入る

## main の取り込み

移行用のブランチの持ち主が、**PR を通さず、手元でマージして push する。** このリポジトリは squash でしかマージできない。main から移行用のブランチへの PR を squash で入れると、main の commit が移行用のブランチの祖先にならず、次の取り込みで同じ所がまた衝突し、最後に main へ入れるときも食い違う。

頻度は週に1回と、pre-release を作る直前。間を空けるほど1回の衝突が大きくなる。

```bash
git switch migration/<周の名前>
git pull --ff-only
git fetch origin
git merge --no-ff --no-commit origin/main
npm ci
npm run verify
npm run verify:rust
git commit --no-edit
git push origin migration/<周の名前>
```

- **`git fetch origin` の後で `git rev-list --count HEAD..origin/main` が `0` なら、main は進んでいない。** 取り込むものが無いので、残りのコマンドと Issue へのコメントを飛ばす（`git merge` は何もせず、`git commit --no-edit` は失敗する）
- 衝突したら `git merge` の後で解く。`src-tauri/Cargo.lock`・`package-lock.json`・`THIRD-PARTY-NOTICES.md` は手で混ぜない。lock は main の側を採ってから（`git checkout --theirs -- src-tauri/Cargo.lock package-lock.json`。このマージでは `--theirs` が main）作り直し（`cargo metadata --manifest-path src-tauri/Cargo.toml --format-version 1 > /dev/null`、`npm install`）、`THIRD-PARTY-NOTICES.md` は `npm run notices` で作り直す
- `npm ci` は `package-lock.json` が変わったときだけでよい
- **`--no-commit` で止める。** 衝突の無い `git merge` は、その場で commit を作る。Claude Code の検証ゲート（`.claude/hooks/verify-gate.sh`）は作業ツリーの変更を見て検証を選ぶので、作業ツリーに変更が残らない `git merge` では何も流さない。止めてから `git commit` すると、マージした結果をゲートが検証する
- **検証ゲートは Claude Code の hook で、人の端末では走らない。** 人の端末の commit で走るのは simple-git-hooks の `npx lint-staged` だけなので、`npm run verify` と `npm run verify:rust` を手で流す
- `--no-edit` を付けないと、マージの commit でエディタが開いて止まる
- Claude Code で流すときは、1行に1つのコマンドにする。`git switch … && git pull` の形はゲートに断られる
- **rebase はしない。** 子の PR の基点が変わり、force push が要る
- push には ruleset の迂回が要る（Repository admin）
- push すると、push の CI が全部の job を流す。結果を見てから次の作業に移る
- 周2 では、取り込みのたびに `git diff origin/main -- src-tauri/src/search/cache/format.rs` を見て、周で上げた `CACHE_VERSION` が残っているかを見る（[`CACHE_VERSION` の決まり](#cache_version-の決まり)）
- 取り込んだら、周の親の Issue に「main の `<SHA>` を取り込んだ」とコメントで1行書く。SHA は `git rev-parse origin/main`（マージの直前に fetch したもの）。[main に入れる条件](#main-に入れる条件)の6で使う
- 取り込んだ main で `design-system/` か `.claude/hooks/` が変わっていたら、`npm run verify:ds` と `npm run test:hooks` も流す（`verify` と `verify:rust` はこの2つを含まない）

## pre-release の作り方

周の中身を、配布物（署名した物）で人が OS ごとに触るための版。

1. 直前に main を取り込み、移行用のブランチの先の push の CI で `CI passed` が緑なのを見る（`gh run list --branch migration/<周の名前> --workflow CI --limit 1`）。緑でない commit から配布物を組まない
2. 移行用のブランチの先にタグを打って push する

   ```bash
   git fetch origin
   git tag v0.5.0-1 origin/migration/<周の名前>
   git push origin v0.5.0-1
   ```

   `release.yml` がタグで走り、3つの OS の4本（macOS arm64・macOS x64・Windows x64・Linux x64）の配布物を組んで Release に上げる。手順と制約は `docs/RELEASE.md`

3. 資産が揃ったら、Release の本文の先頭に「移行の確認のための版。普段使いには入れない」と足す。`release.yml` が置く公式サイトへの2行は残す（`docs/RELEASE.md`）。`gh release view v0.5.0-1 --json body -q .body > /tmp/notes.md` で取り出し、書き足して `gh release edit v0.5.0-1 --notes-file /tmp/notes.md`
4. 周の親の Issue に、タグとその commit の SHA（`git rev-parse 'v0.5.0-1^{}'`）をコメントで1行書く

**版の付け方:**

- 版は、その周を載せて出す次の安定版の版にする。「その時点の最新の安定版の次のマイナー」に `-N` を付ける。今の最新は `v0.4.0` なので、最初の周は `v0.5.0-1`。作り直すたびに N を上げる（`v0.5.0-2`）。作り直したら、確認する人が古い方を入れないよう、前の番号の Release を消す（タグは残す）
- こう選ぶと、確認する人の手元の `0.5.0-1` は、更新器から見て `0.4.x` より新しく `0.5.0` より古い
- 周が main に入る前に main が `v0.5.0` を出したら、次の pre-release は `v0.6.0-1` にする。そのままだと、確認する人の手元が移行を含まない `0.5.0` へ上がる
- 安定版を出すまでは、次の周も同じ版の N を続ける（周1 が `v0.5.0-1` なら、周2 の最初は `v0.5.0-2`）。安定版を出した後の周は、次のマイナー（`0.5.0` を出した後なら `0.6.0-1`）。周を重ねないので番号はぶつからない
- `-` を含むタグは pre-release になり、`/releases/latest` に載らない。今の利用者の更新器には降りない
- `0.5.0-N` から `0.5.0` へ更新器で上がるかは、どの OS でも確認していない（Windows の msi は `-N` を版の4つ目の欄に入れ、MSI は上げるかの比べでその欄を見ない）。安定版が出たら、確認する人は手で入れ直す。最初の周で1回だけ、人の確認の A11 で確認する

**空打ち（`dry_run`）では足りない。** 空打ちは組んだ物を上げず、署名もしないので、配布物そのものを触れない。CSP は配布物でだけ効く。

**確認を終えたら、Release だけを消し、タグは残す。** 誤って入れる利用者を減らすため。ただし最初の周は、A11 が済むまで消さない（A8 で安定版を入れ直した後、A11 のために pre-release を入れ直す資産が要る）。タグは確認した commit を指すただ1つの印で、[main に入れる条件](#main-に入れる条件)の5の起点になる。

```bash
gh release delete v0.5.0-1 -y
```

`--cleanup-tag` は付けない。

## main に入れる条件

次の7つが全部そろったら、移行用のブランチを main へ入れる。周ごとの「main に入れる」Issue（#951〜#953）の完了の条件はこの7つ。

1. その周の Issue の完了の条件が全部満たされている
2. main への PR で `CI passed` が緑。文書だけの取り込みでは push の CI が走らない（`paths-ignore`）ので、PR の CI で判じる
3. [自動の比べ](#自動の比べテスト)が全部一致するか、違いが[受け入れる違いの一覧](#受け入れる違いの一覧)の中だけ
4. 確認したタグの pre-release で（タグより後に入った変更は、条件の5で判じる）、[人の確認](#人の確認pre-release-を-os-ごとに触る)の**欠かせない項目**が全部合格。結果を表にして、main への PR の本文に貼る
5. 確認した pre-release の後に入った変更が、確認した物を動かしていない。`git diff --name-only <確認したタグ>..origin/migration/<周の名前>` が、次のどれにも当たらない
   - (a) その周の差分が触ったファイル（`git diff --name-only $(git merge-base <確認したタグ> origin/main) <確認したタグ>`。確認したタグに取り込み済みの main の変更を除いた、周だけの差分）
   - (b) `src-tauri/Cargo.lock`・`package-lock.json`・`src-tauri/tauri.conf.json`

   重なりは次で出す。何も出なければ当たっていない

   ```bash
   git fetch origin
   comm -12 \
     <(git diff --name-only <確認したタグ>..origin/migration/<周の名前> | sort) \
     <({ git diff --name-only $(git merge-base <確認したタグ> origin/main) <確認したタグ>; printf '%s\n' src-tauri/Cargo.lock package-lock.json src-tauri/tauri.conf.json; } | sort -u)
   ```

   当たったら、次の番号の pre-release を作り、当たった所の人の確認をやり直す。やり直す項目は、その周の項目のうち次の表で当たるもの

   | 当たったファイル                                                                      | やり直す人の確認        |
   | ------------------------------------------------------------------------------------- | ----------------------- |
   | `src-tauri/src/engine/`、`src-tauri/crates/settings/` の下                            | A6・A7・W1〜W3・M1・L2  |
   | `src-tauri/src/book/` の下                                                            | A5                      |
   | `src-tauri/src/kifu/`、`src-tauri/src/workspace/`、`src-tauri/crates/kifu-text/` の下 | A2・A8・W4              |
   | `src-tauri/src/search/` の下                                                          | A3・A4・W4              |
   | `src/` の下                                                                           | A1〜A3・A10・W5・M2・L1 |
   | (b) の3つ、ほかのファイル                                                             | その周の項目の全部      |

   その周の項目に当たるものが無ければ（周1 で `src/` だけが当たったなど）、A8・A9 だけをやり直す

   ディレクトリでなくファイルで見るのは、dependabot が毎月 lock を書き換え、周が触るファイルがディレクトリの外にもあるため

6. squash を押す直前に、最後に取り込んだ main から main が進んでいない。`gh api repos/Rioh1118/obs-shogi/compare/<最後に取り込んだ main の SHA>...main --jq .ahead_by` が `0`。取り込みを1回もしていなければ、SHA は切ったときのもの（どちらも周の親の Issue のコメントにある）。進んでいたら、もう一度取り込んで 2 と 5 を見直す。main の必須のチェックは `strict: false` で、base が古くても止めないので、手で揃える
7. 移行用のブランチを base にした open な PR が0件（`gh pr list --base migration/<周の名前> --state open`）。squash の後にブランチが消えると、GitHub が残った PR の base を main に替え、移行の一部だけを持った PR が main へ向く

### main に入れる手順

1. 移行用のブランチから main へ PR を出す。この PR では `/organize-commits` を使わない（squash で1つの commit になる。組み直すには rebase と force push が要り、ruleset が止める）。本文に次を書く
   - 子の PR と Issue の一覧
   - 閉じる Issue の `Closes #…`（その周の Issue と「main に入れる」Issue。周1 なら `Closes #886` `Closes #887` `Closes #951`）。周の親の Issue（#955 など）は、安定版の後の作業があるので `Closes` に入れない
   - 自動の比べの結果と、受け入れた違い
   - 人の確認の結果の表（列は、項目・確認した場所（OS と版）・結果・違いがあればその中身）
   - 確認した pre-release のタグと、その commit の SHA
   - 見た目を変えるかどうかと、その証跡。普段の PR と同じ決まり（`CLAUDE.md` の「見た目が変わる PR」「見た目を変えない PR」）
2. Copilot のレビューの指摘を resolve する。main は会話の解決を必須にしている
3. **squash を押す直前に、条件の 6 と 7 を見直し、続けてタグを打って push する。** 条件の 6 で取り込み直したら、タグは取り込んだ後の先に打つ。`v` で始めないので `release.yml` は走らない

   ```bash
   git fetch origin
   git tag migration/<周の名前>/merged origin/migration/<周の名前>
   git push origin migration/<周の名前>/merged
   ```

   タグを打った後に main が進んでもう一度取り込んだら、タグを消して打ち直す（`git push origin :refs/tags/migration/<周の名前>/merged` と `git tag -d migration/<周の名前>/merged` の後に上の3行）

4. PR を squash で入れる。main の ruleset は承認1件を求めるので、普段の PR と同じく Repository admin の迂回で入れる。squash の commit の本文は PR の本文になるので、main の履歴にも上の一覧が残る。ブランチは自動で消える
5. **安定版は、利用者が出すと決めたときに出す**（[周と順](#周と順)の注）。`docs/RELEASE.md` の「出し方」で、main の先に、最後の pre-release と同じ版の安定版のタグ（例 `v0.5.0`）を打つ。リリースノートには、まだ安定版に載せていない周の全部の中身と受け入れた違いを書く
6. 移行で最初に出す安定版の後に、人の確認の A11 を1回行い、結果を周1 の親の Issue（#955）にコメントで書く。済んだら pre-release の Release を消す
7. 周の親の Issue は、その周を載せた安定版のタグをコメントに書いてから手で閉じる

子の commit は main に残らない。子の PR と、タグ `migration/<周の名前>/merged` で残る。タグが commit を指し続けるので、ブランチが消えた後も `git bisect` で子の commit を辿れる。

## main の変更を止めないこと

移行の間も、main の変更を止める期間は置かない。main へ PR を入れるのは利用者1人なので、入れる人が順を選べば、確認した物と入る物が同じことを守れる。入れる人は次を守る。

- 周の pre-release を確認している間に、その周が替える所に触る PR を main に入れたら、[main に入れる条件](#main-に入れる条件)の5に当たり、pre-release を作り直す。急がない直しは、周が main に入ってから入れる方が手間が少ない
- 周が main に入った後は、その周の所に触る PR を止めない。安定版を出した後に revert が要ると、[戻し方](#戻し方)の表の「その周の所に main で別の変更が入った後」の行に当たる
- dependabot の PR も同じ扱い（lock は条件の5の (b) に当たる）

| 周                | その周が替える所（目安。判定は条件の5のファイルの差分）                                                                                                                                                                                                                    |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| エンジンと定跡    | `src-tauri/src/engine/`、`src-tauri/src/book/`、`src-tauri/Cargo.toml`・`src-tauri/Cargo.lock`、`THIRD-PARTY-NOTICES.md`、`src-tauri/crates/settings/`（エンジンのプリセット）                                                                                             |
| Rust の棋譜と索引 | `src-tauri/src/kifu/`、`src-tauri/src/search/`、`src-tauri/src/workspace/`、`src-tauri/crates/kifu-text/`、`src-tauri/Cargo.toml`・`src-tauri/Cargo.lock`、`THIRD-PARTY-NOTICES.md`                                                                                        |
| 全部の周          | `src-tauri/Cargo.lock`・`package-lock.json`・`src-tauri/tauri.conf.json`（条件の5の (b)）                                                                                                                                                                                  |
| フロントの棋譜    | `src/entities/game/`、`src/entities/kifu/`、`src/features/game-record/`、`src/entities/file-tree/`、`src/widgets/kifu-stream/`、`src/features/position-navigation/`、`src/shared/`（0 周で置いた値の型）、`package.json`・`package-lock.json`、`src-tauri/tauri.conf.json` |

外の参加者が main へ PR を出すようになったら、止める期間を置くかを決め直す。

## 戻し方

| 壊れたと分かった所                                                            | 戻し方                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| pre-release を触っているとき                                                  | 移行用のブランチで子の PR として直し、次の番号の pre-release を作る。main は何も変わらない                                                                                                                                                                                                                 |
| main に入れた後、安定版を出す前                                               | main で、squash の commit を revert する PR を出す。CI を通して入れる                                                                                                                                                                                                                                      |
| 安定版（例 `v0.5.0`）を出した後で、その周の所に main で別の変更が入っていない | 同じ revert を main に入れ、**版を上げて**出す（例 `v0.5.1`）                                                                                                                                                                                                                                              |
| その周の所に main で別の変更が入った後                                        | 既定は、直しを main に入れて版を上げる。revert はその変更と衝突する。revert するなら、衝突を解いた後に自動の比べを流す                                                                                                                                                                                     |
| 次の周が main に入った後、または次の周の途中                                  | 前の周だけを revert しない。後の周は前の周が足した oxshogi の依存と `THIRD-PARTY-NOTICES.md` の上に乗るので、単独の revert は衝突するかビルドを壊す。直しを入れて版を上げるか、後の周から順にまとめて revert する。次の周のブランチが開いていたら、revert を取り込む前にその周をいったん止めて扱いを決める |

- **安定版を出した後に前の版（`v0.4.x`）を出し直しても、誰にも降りない。** 更新器（`tauri-plugin-updater`）は、既定では今の版より新しい版だけを入れる（obs-shogi は版の比べ方を替えていない）。Release を消す・pre-release にするといった、前の資産を `/releases/latest` に戻す方法も同じ理由で効かない。戻すときは revert を新しい版で出す
- 小さい壊れ方なら revert せず、直しを main に入れて版を上げてもよい。直しが半日で済むかで決める
- revert で戻る作りは、移行の前の作りそのもの。戻したときのデータは[利用者のデータへの影響](#利用者のデータへの影響)の「前の版に戻したとき」の列と同じ
- **revert の後にもう一度入れるとき**は、main から新しい名前の移行用のブランチ `migration/<周の名前>-2` を切る（前の名前の `…/merged` のタグが残っていて、同じ名前では打てない）。最初の子の PR で revert の commit を revert し、直しを次の子の PR で足して、[main に入れる条件](#main-に入れる条件)を通し直す。`CACHE_VERSION` は使い直さない
- pre-release を入れた確認する人の手元は、安定版が出るまで自動では動かない。移行を取りやめたときも、確認する人は安定版を手で入れ直す

## `CACHE_VERSION` の決まり

局面検索の索引のキャッシュは、版（`src-tauri/src/search/cache/format.rs` の `CACHE_VERSION`）が等しくなければ捨てて全件を作り直す。上げる向きも下げる向きも同じ扱い。番号が等しいかしか見ないので、**番号を取り違えると古い索引を正しいものとして読む。**

- **上げるのは周2 で1回。** 棋譜を読む crate を替え（#881）、索引の位置の付け方も変える（#884）が、周の中の途中の版は利用者に配らないので、1回にまとめる。周1 と周3 は索引に触らない
- **値は「取り込んだ時点の main の値 + 1」。** 今の main は 5 なので、周の途中で main が動かなければ 6。周の途中で main が別の理由で上げると、同じ行を同じ値に変えた差分は衝突せずにマージされ、周の分が消える。取り込みのたびに `git diff origin/main -- src-tauri/src/search/cache/format.rs` で、周で上げた差分が残っているかを見る
- **一度配った番号は使い直さない。** revert の後に入れ直すときは、revert の前に配った番号より大きくする（`v0.5.0` で 6 を配り、revert で 5 に戻したなら、入れ直しは 7）。前の索引を作った版のまま開いていないフォルダがあると、同じ番号の別の形を読むため
- **revert で 6 から 5 に戻すのはよい。** 5 は前の版と同じ形なので、そのまま配れる
- 同じファイルの `LATEST_RETIRED_CACHE_VERSION` も一緒に動かす
- 今のテストは1つ前の版（`CACHE_VERSION - 1`）を捨てることだけを見る。前の版に戻したときに当たるのは「新しい版を捨てる」なので、`CACHE_VERSION + 1` を捨てるテストを #947 で足す

## oxshogi の取り込み方

oxshogi は crates.io（`oxshogi`・`oxshogi-usi`・`oxshogi-book`）と npm（`oxshogi`。WASM のパッケージ）で配られる。4つは同じ版で、タグは1つ（`vX.Y.Z`）。obs-shogi は今 0.2.3 を使っている（周1 で 0.2.0 を入れ、周2 の後に 0.2.1、周3 の後に 0.2.2、その後 0.2.3 へ上げた）。

**Rust と JS は同じ版の oxshogi を使う。** 索引（Rust）と画面（WASM）が同じ読み手と同じ位置の付け方を使うことが、局面検索から開いた局面が一致する前提だから。

| 周                 | 入れ方                                                                                                                             |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| 周1 エンジンと定跡 | `src-tauri/Cargo.toml` の `[workspace.dependencies]` に、`oxshogi`・`oxshogi-usi`・`oxshogi-book` を `version = "=0.2.0"` で書いた |
| 周2 Rust の棋譜    | 周1 で入れたものを使う。版を上げるなら下の「版を上げるとき」                                                                       |
| 周3 フロント       | `package.json` に、Rust と同じ版を範囲なしで書く（今なら `"oxshogi": "0.2.3"`）                                                    |

```toml
oxshogi = "=0.2.3"
oxshogi-usi = "=0.2.3"
oxshogi-book = "=0.2.3"
```

- 書く場所は `[workspace.dependencies]` だけ（`src-tauri/Cargo.toml` の冒頭の決まり）
- 0.x の間は版をきっちり固定する。Rust は `=0.3.0`、npm は `"0.3.0"`（範囲を付けない）。oxshogi は `0.MINOR` を上げた版で壊す変更を含みうる
- **1つのビルドで、git の依存の oxshogi と crates.io の oxshogi を混ぜない。** 混ぜると別の crate になり、型がつながらない。oxshogi の直しを出る前に試したくても、`[patch]` などで git の依存を足さず、新しい版が crates.io に出るのを待つ
- 公開の項目は crate のルートから引く（`oxshogi::Position`、`oxshogi_usi::UsiMachine`、`oxshogi_book::BookKey`）。モジュールは非公開
- oxshogi を初めて入れる PR（周1 の #886 か #887）で `THIRD-PARTY-NOTICES.md` を作り直す（`npm run notices`）
- WASM（周3）は使う前に1回初期化する。画面は `await init()`、vitest は setupFiles で `initSync({ module: <.wasm のバイト列> })`。`.wasm` は `oxshogi/oxshogi_wasm_bg.wasm`。Vite で読めなければ `optimizeDeps.exclude` に `oxshogi` を足す（未確認）

**版を上げるとき:**

- 版を上げる PR は、その間の oxshogi の変更（`CHANGELOG.md` の節か commit の一覧）と、自動の比べの結果を本文に持つ
- 3つは同じ版で動くので、周2 で上げると、周1 で確認した `oxshogi-usi` と `oxshogi-book` も動く。oxshogi で `git diff <前の版>..<新しい版> --stat -- crates/oxshogi-usi crates/oxshogi-book` が空でなければ、自動の比べの4・6 を流し、その周の pre-release で周1 の人の確認（A5〜A7、W1〜W3、L2）もやり直す
- Rust と npm の版が同じかは、`src-tauri/Cargo.lock` の `oxshogi` の `version` と `source`（crates.io であること）と、`package-lock.json` の `node_modules/oxshogi` の `version` を比べるテストで見る。テストは npm の `oxshogi` を最初に入れる PR（周3 の #882）で足す

**帰属表示（周3）:** 今の生成器（`scripts/generate-third-party-notices.mjs`）は、各パッケージから名前が `LICENSE`・`COPYING`・`NOTICE` で始まるファイルだけを読む。npm の `oxshogi` は、`.wasm` に組み込んだ Rust の crate の表示を `THIRD-PARTY-NOTICES.md` として中に持つが、名前が当たらないので拾われない。#882 で、npm のパッケージが持つ `THIRD-PARTY-NOTICES.md` を取り込むよう生成器を直す。`--check` は「生成器の出力と同じ」しか見ないので、`.wasm` に組み込んだ crate の表示が載っていることは人が確認する。

## 移行の確認

替える前（main）と替えた後（移行用のブランチ）を、同じ題材で比べる。比べる道具は、替える前の main に先に入れる（#947）。両方で同じ物差しを使うため。

### 自動の比べ（テスト）

| #   | 比べるもの                                         | 題材                                                                                                                                                                                                                                                                                                                                                                                                          | 合格の条件                                                                                                       | 用意する Issue                                                                                                                                                                                                                                                                      | 使う周   |
| --- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| 1   | 保存の本文（開いて何もせず保存、編集してから保存） | 共有の fixture `src-tauri/tests/fixtures/kifu_save_round_trip.json`（開く4形式・編集7種）。駒落ち・特殊な手・分岐の深いもの・コメントの多いものを `samples` に足した。駒落ち・特殊な手・深い分岐はこのリポジトリで書き、コメントの多い棋譜と詰将棋の変化は oxshogi の自作の題材（MIT）から取った。converter 由来の棋譜は、oxshogi の `docs/test-data-sources.md` が出所を「分からない」としているので取らない | 全部の題材で本文が同じか、違いが受け入れる一覧の中だけ                                                           | 今ある（#928）。題材は #947 で足す                                                                                                                                                                                                                                                  | 周2、周3 |
| 2   | 実際の棋譜での保存の本文                           | 利用者の手元の棋譜のフォルダ（リポジトリに入れない）                                                                                                                                                                                                                                                                                                                                                          | 違いの種類が全部受け入れる一覧にある                                                                             | #947 で今の書き手の側を置いた（`src-tauri/examples/save_drift.rs`。索引の読み手で読み、保存のコマンドの書き手で書き、元の本文との違いの種類ごとの数だけを出す。名前と本文は出さない）。oxshogi の書き手を足して2つの書き手の本文を比べるのは周2（#881）                             | 周2      |
| 3   | 局面検索の結果と、結果から開いた局面               | 1 の題材から索引を作り、各局面を引く。空の変化（#199）を含む題材を入れる                                                                                                                                                                                                                                                                                                                                      | 当たりの件数が同じ。当たった全部の位置で、開いた局面が引いた局面と同じ                                           | #947（共有の fixture `search_hits.json`。Rust の `every_position_hits_the_same_places` が「局面 → 当たった棋譜と位置」を比べ、TS の `searchHits.check.test.tsx` がその位置を画面の読み手で開いて SFEN を比べる。#199 で着かない当たりは `unreached` に並べてあり、#884 で空にする） | 周2、周3 |
| 4   | 定跡の候補手と辿った手順                           | `src-tauri/src/book/commands/golden.rs` の題材。反則の手を含む定跡の題材を足す                                                                                                                                                                                                                                                                                                                                | 同じ。違いは受け入れる一覧の B1〜B3 だけ                                                                         | 今ある。反則の手の題材は #947 で足した（`a_db_book_with_illegal_moves_stops_at_the_illegal_move`）                                                                                                                                                                                  | 周1      |
| 5   | 新しい版で書いた棋譜を、前の版が読めるか           | 1 の題材を oxshogi で書いた本文                                                                                                                                                                                                                                                                                                                                                                               | 全部読め、読んだ棋譜が書く前と同じ（受け入れた違いを除く）                                                       | 周2（#881）で converter を dev-dependency に残して読む Rust のテスト。周3 で同じ本文を tsshogi で読む TS のテスト。どちらも最後の周を載せた安定版を1つ出した後に消す                                                                                                                | 周2、周3 |
| 6   | エンジンの状態の表                                 | `docs/state-transitions/engine.md` の表と、表のセルを名前に持つテスト（`src-tauri/tests/state_transition_cells.rs` が突き合わせる）。実際のエンジンの記録（`src-tauri/tests/fixtures/usi/` の `yaneuraou-v830.usi.txt`・`yaneuraou-v900.usi.txt`・`zermelo.usi.txt`）をプリセット編集の取得に流したときに、画面へ返す値とエンジンが受けた行                                                                   | 表の全部の組のテストが通る。記録から画面へ返す値とエンジンが受けた行が同じか、違いが受け入れる一覧の E1〜E8 だけ | 表のテストは今ある。記録は `usi` の応答だけを持つので、#947 でプリセット編集の取得（`EngineProber::probe`）に流し、画面へ返す値とエンジンが受けた行を固定した（`recorded_engines_probe_to_the_same_screen_values`、期待値は `src-tauri/tests/fixtures/usi/` の `*.probe.json`）     | 周1      |
| 7   | 研究局面の SFEN                                    | 今の書き手が書く SFEN の形（手番・持ち駒の並び・手数）                                                                                                                                                                                                                                                                                                                                                        | 全部読める。新しい書き手の SFEN を `sfenToPositionKey` に通すと同じ鍵になる                                      | #947                                                                                                                                                                                                                                                                                | 周3      |
| 8   | 索引のキャッシュの版                               | `src-tauri/src/search/cache/format.rs` のテスト                                                                                                                                                                                                                                                                                                                                                               | 1つ前の版も1つ後の版（`CACHE_VERSION + 1`）も捨てて作り直す                                                      | #947 で足した（`an_index_written_by_a_newer_version_cannot_be_read`）                                                                                                                                                                                                               | 周2      |
| 9   | 画面の撮り比べ                                     | `npm run verify:screens` の見本データの全画面。main と同じチェックアウトで撮って画素を比べる                                                                                                                                                                                                                                                                                                                  | 画素が同じ。違う画面は、同じ版を2回撮っても揺れる画面と、受け入れた違いが見える画面だけ                          | 今ある                                                                                                                                                                                                                                                                              | 周3      |
| 10  | WASM の初期化                                      | vitest の setupFiles と、起動の入口                                                                                                                                                                                                                                                                                                                                                                           | 初期化を失敗させても白い画面にならず、エラーの文が出る                                                           | #882                                                                                                                                                                                                                                                                                | 周3      |
| 11  | Rust と WASM が同じ oxshogi                        | `src-tauri/Cargo.lock` と `package-lock.json`                                                                                                                                                                                                                                                                                                                                                                 | 同じ版で、どちらも登録所から                                                                                     | #882                                                                                                                                                                                                                                                                                | 周3      |

- 1〜3・5・7 は、oxshogi に替えた後も同じテストが残る形に書く。読み手を替えると一緒に消える内部の関数ではなく、Tauri のコマンドとフロントの入口から呼ぶ（`golden.rs` の書き方に倣う）
- 4 と 6 は今あるテストが物差しになる。周の中では、テストの中身を書き換えずに通すことが確認になる。書き換えたら、その差分が受け入れる違いの候補になる

### 保存の fixture の扱い

`CONTRIBUTING.md` の「機械で止めているもの」の `kifuSaveRoundTrip`・`editSaveRoundTrip` の行は、移行の中では次のとおり読む。

- **周2（Rust の書き手を替える #881）:** 共有の fixture `kifu_save_round_trip.json` の `saved`（`opened` と `edits` の両方）と、`opened` の `drift` を1回だけ作り直す。`jkf` の列は動かさない。違いは受け入れる一覧の K1〜K6 の中だけであること。ほかの保存の fixture（`csa_header_round_trip.json`・`kifu_tags_round_trip.json`・`new_kifu_files.json`）も、違いが K1〜K6 の中なら同じ周で作り直す
- **周3（フロントの棋譜の持ち方を替える #882・#883）:** どちらも作り直さない。同じ本文になるまで直す

周2 の本文の違いは、どれも元のファイルに近づく向き。作り直さないと、oxshogi の書き方を converter の崩れた書き方に合わせることになる。周3 で物差しを動かさないという決まりの目的は、`jkf` の列を動かさなければ保てる。

### 人の確認（pre-release を OS ごとに触る）

確認する場所: macOS は作者の手元（実機）。更新の確認をする A9・A11 は通信が要るので、通信の無い確認場所（今の UTM の Windows）では行えない。そのときは通信のある Windows の機械で行い、場所を結果に書く。Windows は UTM の Windows 11 ARM（x64 のエミュレーション）、Linux は Docker（Xvfb、Ubuntu 22.04、WebKitGTK）。どちらも実機ではない（`docs/PLATFORMS.md` の「実機で確認する振る舞い」と同じ場所）。実機があれば実機を使い、使った場所を結果に書く。

比べる相手は、周を始めたときの最新の安定版（例 `v0.4.x`）。「前と同じ」は、その安定版と同じ振る舞いをいう。ただし、安定版の後に main へ入った変更による違いは、移行の違いに数えない。違いが見えたら、`git log --oneline <安定版のタグ>..<周を切った commit>` にその振る舞いを変えた commit があるかを見る。合格の条件が「安定版と同じ」と言わない項目（W1 のコンソールのウィンドウなど）は、条件の文のとおりに判じる。

「欠かせない」の列が「○」の項目は、合格しないと main に入れない。それ以外は「未確認」のまま入れてよい。確認していない項目は「未確認」と書き、確認できなかった理由を添える。

**全部の OS で行う**

| #   | 前の状態                                                                                                  | 手順                                                                                   | 合格の条件                                                                                                                                | 使う周            | 欠かせない |
| --- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | ---------- |
| A1  | 作業フォルダに、KIF・KI2・CSA・JKF の棋譜と、名前に日本語と空白を含む棋譜がある                           | 1つずつ開き、手を進めて戻し、分岐へ移る                                                | どれも開け、盤・持ち駒・棋譜の一覧が安定版と同じ                                                                                          | 周3               | ○          |
| A2  | A1 の棋譜                                                                                                 | 手を足す・分岐を入れ替える・分岐を消す・コメントと見出しを書く。保存して閉じ、開き直す | 開き直した棋譜に、した編集が全部ある。保存した本文の違いが受け入れる一覧の中だけ                                                          | 周2、周3          | ○          |
| A3  | 作業フォルダの索引ができている                                                                            | 局面検索で3局面を引き、当たりから棋譜を開く                                            | 開いた局面が引いた局面と同じ。空の変化を含む棋譜でも同じ                                                                                  | 周2、周3          | ○          |
| A4  | 安定版で索引を作ったフォルダ                                                                              | pre-release で開く                                                                     | 索引を作り直す表示が出て、終わると検索できる                                                                                              | 周2               | ○          |
| A5  | 定跡（`.db` と `.ybb`）を置いてある                                                                       | 定跡を開き、初手の局面と3手進めた局面の候補手を見る。辿る手順を出す                    | 候補手が安定版と同じ。辿る手順の違いが受け入れる一覧の中だけ                                                                              | 周1               | ○          |
| A6  | エンジンを1つ以上入れてある                                                                               | 検討を始めて止める。詰み探索。エンジンと対局を1局                                      | 読み筋・評価値・詰みの答え・指し手が出る。止める・閉じるで残るプロセスが無い（OS のプロセスの一覧で見る）                                 | 周1               | ○          |
| A7  | エンジンのプリセットを保存してある                                                                        | pre-release で開き、プリセットの値を見る。1つ変えて保存                                | 値が安定版と同じ。変えた値で起動する                                                                                                      | 周1               | ○          |
| A8  | pre-release で、その周の項目のうち A2・A4・A7 に当たるものをした後（周1 は A7、周2 は A2・A4、周3 は A2） | 安定版を手で入れ直し、同じ作業フォルダを開く                                           | した項目の結果が残っている。A2 で保存した棋譜が開け、内容が同じ。索引は作り直して検索できる。プリセットが残る                             | 全部              | ○          |
| A9  | pre-release が入っている                                                                                  | 更新の確認を手で行う                                                                   | 「更新なし」。安定版へ下がらない                                                                                                          | 全部              | ○          |
| A10 | 大きな棋譜（変化の多いもの）を開いてある                                                                  | 開く・閉じるを 20 回繰り返し、OS の道具でアプリのメモリを見る                          | 増え続けない                                                                                                                              | 周3               |            |
| A11 | pre-release（`vX.Y.Z-N`）が入っている。同じ版の安定版が出た                                               | 更新の確認を手で行い、入れる                                                           | 安定版に上がり、二重に入っていない（Windows の「アプリ」の一覧が1つ）。不合格でも、手で入れ直すと決めてあるので main に入れるのは止めない | 最初の周で1回だけ |            |

**Windows**

| #   | 前の状態                                                                                                | 手順                                                                         | 合格の条件                                                                                                                           | 使う周   | 欠かせない |
| --- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | -------- | ---------- |
| W1  | エンジンを入れてある                                                                                    | エンジンを起こす（アプリの起動・プリセットの保存・ワークスペースの切り替え） | コンソールのウィンドウが出ない（`src-tauri/src/main.rs` の subsystem の属性と、起こすときの `CREATE_NO_WINDOW` は obs-shogi に残る） | 周1      | ○          |
| W2  | エンジンが `\r\n` で行を返す（Windows 版の YaneuraOu）                                                  | 検討を始める                                                                 | 読み筋と評価値が出る。`info string` の終わりに余計な字が付かない                                                                     | 周1      | ○          |
| W3  | エンジンと評価関数のフォルダが、日本語と空白を含むパス（例 `C:\Users\me\将棋 エンジン\eval dir`）にある | 起動し、評価関数のフォルダの option を設定して検討                           | 起動し、設定した値でエンジンが読む                                                                                                   | 周1      | ○          |
| W4  | 作業フォルダが `\\?\` の付く書き方になるパス（長いパス、または subst のドライブ）                       | 棋譜を開いて保存し、局面検索から開く                                         | 安定版と同じに開け、保存できる（subst は #898 で開けないことが分かっている。安定版より悪くならないことを見る）                       | 周2、周3 |            |
| W5  | なし                                                                                                    | 棋譜を開く                                                                   | WASM が読み込まれ、開ける（WebView2 での CSP の `'wasm-unsafe-eval'`）                                                               | 周3      |            |

**macOS**

| #   | 前の状態                                             | 手順             | 合格の条件                                                                         | 使う周 | 欠かせない |
| --- | ---------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------- | ------ | ---------- |
| M1  | 隔離の属性の付いたエンジン（ブラウザで落としたもの） | エンジンを起こす | 起こす前の確認が安定版と同じに出る（`launchable.rs` は obs-shogi に残る）          | 周1    | ○          |
| M2  | なし                                                 | 棋譜を開く       | WASM が読み込まれ、開ける（WKWebView での CSP）                                    | 周3    | ○          |
| M3  | macOS 11 か 12（Safari 16.4）の機械が手に入れば      | 棋譜を開く       | 開ける。手に入らなければ「未確認」と書く（`docs/PLATFORMS.md` の対応する版の下限） | 周3    |            |

**Linux**

| #   | 前の状態             | 手順               | 合格の条件                             | 使う周 | 欠かせない |
| --- | -------------------- | ------------------ | -------------------------------------- | ------ | ---------- |
| L1  | なし                 | 棋譜を開く         | WebKitGTK で WASM が読み込まれ、開ける | 周3    | ○          |
| L2  | エンジン（Linux 版） | 検討を始めて止める | 読み筋が出て、止まる                   | 周1    | ○          |

周ごとの項目（A9 は A8 の前に行う。A8 で安定版に入れ直すため）:

| 周                    | 項目                                     |
| --------------------- | ---------------------------------------- |
| 周1 エンジンと定跡    | A5〜A9、W1〜W3、M1、L2。最初の周なら A11 |
| 周2 Rust の棋譜と索引 | A2〜A4、A8、A9、W4                       |
| 周3 フロント          | A1〜A3、A8〜A10、W4、W5、M2、M3、L1      |

## 受け入れる違いの一覧

oxshogi に替えると変わる振る舞いのうち、obs-shogi の利用者に見えるもの、見えうるもの。「扱い」の列は決まったこと。「受け入れる」でない行は、oxshogi に直してもらうか、obs-shogi の側で今の振る舞いを保つ。

**エンジン（周1）**

| #   | 違い                                                                                | 見える場面                                                                                                                                   | 扱い                   |
| --- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| E1  | `nodes` などが 2,147,483,647 を超えても `info` の行を読む                           | 今は超えた後の行を全部捨て、長い検討で候補手と評価値が止まる。替えると止まらない                                                             | 受け入れる（直る向き） |
| E2  | 行末の `score`、`depth` の直後でない `seldepth`、`score mate + lowerbound` を読む   | そう書くエンジンで、今は候補手が出ない・評価値が更新されない                                                                                 | 受け入れる（直る向き） |
| E3  | `info string` と `id` の値の空白を詰めない                                          | 定跡のパスに空白が続くと、今は誤った「定跡を読めたか分からない」が出る。替えると正しく判じる。名前に空白が続くエンジンは、画面の名前が変わる | 受け入れる             |
| E4  | `option` の長さの上限を、名前と文字列の値にだけ当てる                               | 数字の欄が 4KiB を超える行だけ。今は設定の画面から消え、替えると値の無い形で出る                                                             | 受け入れる             |
| E5  | 探索の局面を書く前に、読めない SFEN と指せない手を断る                              | 壊れた局面のときだけ。エンジンの反応に任せていたものが、アプリの断りに変わる                                                                 | 受け入れる             |
| E6  | 状態機械の3点（閉じた後の行を捨てる、値の確認中の `readyok`、確認より先の `usiok`） | 見えない（obs-shogi の呼び方では起きない）                                                                                                   | 受け入れる             |
| E7  | 名前に語 `value` を含む `option` の値を、エンジンへ送らずに記録し、準備を進める     | そういう名前の `option` を持つエンジンだけ。前も別の名前と読まれる行を書いていたので、設定が効かないのは同じ（#962）                         | 受け入れる             |
| E8  | 評価値・深さ・`multipv` が画面の型（i32・u32）に入らないとき、端の値に寄せる        | 今はそういう `info` の行を丸ごと読めない。替えると端の値で出る（#962）                                                                       | 受け入れる（直る向き） |

**定跡（周1）**

| #   | 違い                                                                                        | 見える場面                                                                                                               | 扱い                                                                                                                                                                                                                                                             |
| --- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | 局面の行の持ち駒の枚数の先頭の 0（`01P`）・0 枚（`0P`）・数字を含む手数を受ける             | 今は開けない定跡が開けるようになる                                                                                       | 受け入れる                                                                                                                                                                                                                                                       |
| B2  | 辿る手順が、反則の手（二歩、王手が残る手）で止まる。余分な字の付いた手（`7g7fxyz`）は辿れる | その局面で指せない手を含む定跡だけ。「この先」の列が短くなる                                                             | 受け入れる                                                                                                                                                                                                                                                       |
| B3  | `.ybb` の索引が並んでいないと、引くときに失敗を返す                                         | 索引が厳密に並んでいない `.ybb` だけ。今は「この局面はこの定跡にありません」、替えると「この局面は引けませんでした」の帯 | 受け入れる                                                                                                                                                                                                                                                       |
| B4  | 失敗の文面が粗くなる（SFEN の読めない理由、行の抜き書きが 120 字から 64 字、辿った手数）    | 失敗したときの文面だけ                                                                                                   | **今の文面を保つ。** 理由を返す SFEN の読み手を oxshogi に求める（oxshogi#147）。0.3.0 で `Position::parse_sfen` として入った。乗り換えるまでは obs-shogi に今の SFEN の検査を残す。`docs/state-transitions/book-key-failures.md` の表とテストを書き直さずに済む |

**棋譜の保存と索引（周2）**

| #   | 違い                                                                                                                                        | 見える場面                                                                                                                                                         | 扱い                                                                                                                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| K1  | KIF で、変化のある手の行末に `+` を書く                                                                                                     | 保存した KIF。今は消える `+` が元のファイルどおりに残る（fixture の `drift` が減る）                                                                               | 受け入れる                                                                                                                                    |
| K2  | KI2 で、1行に並べた手の間の空白を詰めない                                                                                                   | 保存した KI2。元のファイルに近づく                                                                                                                                 | 受け入れる                                                                                                                                    |
| K3  | 時間の無い手に、KIF は `( 0:00/…)`、CSA は `T0` を書く                                                                                      | 盤で指した手を KIF か CSA で保存したとき。開き直すと今も 0 秒が入るので、開いた棋譜は同じ。CSA の分は周2 の人の確認（A2）で見つかり、#969 を入れたときに受け入れた | 受け入れる                                                                                                                                    |
| K4  | KIF・KI2 の見出しの行の順が、保存のたびに変わらない                                                                                         | 保存した KIF・KI2（今は converter が `HashMap` の順で書く）                                                                                                        | 受け入れる                                                                                                                                    |
| K5  | CSA の `$OPENING` の行の位置                                                                                                                | 保存した CSA                                                                                                                                                       | 受け入れる                                                                                                                                    |
| K6  | 盤で組んだ後手番の新規作成で、KIF・KI2 に `手合割：その他` の行が無く、CSA に `P-` の行が増える                                             | 新規作成したファイル                                                                                                                                               | 画面が開き直せれば受け入れる（TS のテスト `newKifuFixture` で見る）                                                                           |
| K7  | `FUSENSHO`・`FUSENPAI`（converter が足した語）を名前だけの特殊な手と読み、KIF に英字のまま書く                                              | その語を含む JKF を保存したとき                                                                                                                                    | **受け入れない。** oxshogi で不戦勝・不戦敗と読むよう求める（oxshogi#146）                                                                    |
| K8  | 読み残した行のある棋譜も索引に入る                                                                                                          | 今は索引に入らない棋譜が、検索に出るようになる（推測）                                                                                                             | 受け入れる                                                                                                                                    |
| K9  | 封じ手の後ろの手と、同じ手の兄弟の扱いが tsshogi（画面の読み手）と同じになる                                                                | 該当する棋譜で、索引の位置が画面と揃う                                                                                                                             | 受け入れる（直る向き）                                                                                                                        |
| K10 | 分岐が 41 段より深い JKF を受けない                                                                                                         | 新規作成・保存・取り込み。今も Tauri のコマンドの引数を serde_json が読むので、深い所は同じ上限に当たる見込み（推測）                                              | 周2 では今と同じかを、自動の比べの1の題材（深い分岐）で見る。oxshogi#84 は閉じたので、v0.1.0 で深い分岐も読める見込み                         |
| K11 | 局面検索に入れた SFEN が読めないときの理由が、9種から3種（「empty sfen」「invalid sfen: <入れた文字列>」「too many pieces in hand」）になる | 局面検索の SFEN の欄に読めない文字列を入れたとき。理由は画面にそのまま出る                                                                                         | 受け入れる（#969 を入れたときに決めた）。oxshogi#147 が理由を返すようになったら、元の細かさに戻す。定跡の側は B4 のとおり今の文面を保っている |

**フロント（周3）**

| #   | 違い                                                                                                        | 見える場面                                                           | 扱い                                                                                             |
| --- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| F1  | 特殊な手の語: 時間切れ→切れ負け、詰→詰み、勝ち宣言→入玉、引き分け宣言→引き分け、先手反則負け→先手の反則負け | 棋譜の一覧・評価値の推移・対局の開始の断り                           | 受け入れる。KIF の本文に書く語と画面の語が揃う。`MATTA`・`ERROR` の語は周3 で見る                |
| F2  | 型に合わない値を持つ JKF を開かない（同じキーが2つの見出し、整数でない座標など）                            | そういう JKF を開いたとき。今の tsshogi は読める所まで読む           | 受け入れる。開けないときは読めない理由を画面に出し、ファイルは変えない                           |
| F3  | 分岐が 41 段より深い JKF を開かない                                                                         | そういう JKF（今の tsshogi は読む）                                  | **受け入れない。** oxshogi#84 は閉じた（v0.1.0 に入る）。周3 の題材に深い分岐の JKF を入れて見る |
| F4  | 投了などの後に手を指すと、oxshogi は1つ前の手の分岐として足す                                               | 今は「終局した局面の後には指せません」で断る                         | **今の振る舞いを保つ。** obs-shogi の側で `append` の前に断る                                    |
| F5  | 消費時間の合計を、各手の消費時間から数え直す                                                                | 対局の記録を、合計が各手の和と食い違う棋譜の続きに書いたとき（推測） | 受け入れる                                                                                       |
| F6  | 手合割5種（三枚落ち・五枚落ち・左五枚落ち・右七枚落ち・左七枚落ち）を KIF・KI2 から正しく読む               | 今の tsshogi は平手で読み、保存すると手合割が変わる                  | 受け入れる（直る向き）                                                                           |
| F7  | CSA の `$EVENT` を棋戦として読む                                                                            | CSA を開いたときの見出し。今の画面も棋戦と読む見込み（推測）         | 受け入れる。周3 の題材で見る                                                                     |
| F8  | 反則の手で自分の駒を取る棋譜の、開いた直後の局面が正しい開始局面になる                                      | 壊れた棋譜だけ                                                       | 受け入れる（直る向き）                                                                           |

USEN の書き方の違いは、obs-shogi が USEN を使わないので見えない。JKF の保存でしおり・秒より細かい消費時間などを失うのは、今も開くときに tsshogi を通すので同じ。

## 利用者のデータへの影響

どのデータも、移行で壊れず、前の版に戻しても読める。棋譜は、自動の比べの5を足すまで「前の版が読める」と言い切れない。

| データ                                                 | 移行で変わるか                               | 新しい版に上げたとき                                              | 前の版に戻したとき                                                                                            |
| ------------------------------------------------------ | -------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 局面検索の索引のキャッシュ                             | 変わる。周2 で `CACHE_VERSION` を上げる      | 版が違うので捨て、全件を作り直す（1回だけ時間がかかる）           | 前の版は新しい版を読めず、捨てて作り直す。壊れない                                                            |
| 保存した棋譜                                           | 保存したときだけ変わる。開くだけでは書かない | 保存の本文が oxshogi の書き方になる（受け入れる違い）             | 前の版が新しい本文を読めることを、自動の比べの5で見る。読めない書き方が見つかったら、その周は main に入れない |
| 定跡                                                   | 変わらない。アプリは定跡を読むだけで書かない | 開ける定跡が増える。辿る手順が反則の手で止まる                    | 影響なし                                                                                                      |
| 設定（キーの割り当て・エンジンのプリセット・研究局面） | 形は変わらない                               | 研究局面の SFEN を新しい読み手が読めることを、自動の比べの7で見る | 新しい版が書いた SFEN を前の版が読めることを、同じ所で見る                                                    |

- キャッシュのファイルの名前はプロジェクトのパスだけで決まる。新旧の版は同じファイルを上書きし合う。版を行き来するたびに作り直すが、壊れはしない
- エンジンのプリセットは option の値を持つ。oxshogi-usi は `spin` を `i64` で持ち、obs-shogi は `i32` で持つ。obs-shogi の側で `i32::try_from` で収めて渡せば、保存する値は変わらない（`i64` のままフロントへ渡すと、2^53 を超える値が JavaScript で精度を失う）

## 機能と oxshogi の関数の対応

obs-shogi が今のライブラリから使う機能ごとに、oxshogi の置き換え先と、振る舞いの違いを並べる。調べた版は obs-shogi `cdf9e799` と、oxshogi の v0.1.0 の前の `68d3626`。v0.1.0 では公開の項目を crate のルートから引く。表の名前がルートにあることは、v0.1.0 の各 crate の `lib.rs` の `pub use` で見た。

oxshogi の名前は crate のルートから書く（`oxshogi::import_kif`、`oxshogi_usi::UsiMachine`）。obs-shogi のパスは、Rust は `src-tauri/src/`、フロントは `src/` からの相対。

### 棋譜の読み書き（Rust。周2 の #881・#884）

| #   | 機能                                                   | obs-shogi の使う所                                                                                                                                      | 今の提供元                       | oxshogi                                                                                                  | 違い                                                                                                                                                                                                             |
| --- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| K1  | KIF を読む                                             | `search/read/kifu_reader.rs`（`read_portable` 経由）                                                                                                    | converter                        | `oxshogi::import_kif`。返すのは JKF でなく木（`oxshogi::ImportedRecord`）                                | 読み残した行を `skipped_lines` で返す（converter は `Err`）。封じ手の後ろの手を分岐として読む。同じ手の兄弟を1つにまとめる                                                                                       |
| K2  | KI2 を読む                                             | 同上                                                                                                                                                    | converter                        | `oxshogi::import_ki2`                                                                                    | K1 と同じ                                                                                                                                                                                                        |
| K3  | CSA を読む                                             | `search/read/csa.rs`                                                                                                                                    | converter                        | `oxshogi::import_csa`                                                                                    | `'*` でない `'` の行を読み飛ばした行として返す（画面と同じ）。`$EVENT` を棋戦に読む。画面が開けない形を先に断る `viewer_refuses` は要らなくなる見込み（推測）                                                    |
| K4  | JKF を読む                                             | `kifu_reader.rs`（`parse_jkf_file`）                                                                                                                    | converter                        | `oxshogi::import_jkf_string`。ファイルを開くのは呼び出し側                                               | `{preset: "HIRATE", data: 盤}` の JKF を、今の索引は `data` で、oxshogi は `preset` で読む（画面と揃う）                                                                                                         |
| K5  | 文字コードを総当たりして読む（索引）                   | `search/read/encoding.rs`（`read_portable`・`try_other_encodings`）                                                                                     | converter＋自前                  | `oxshogi::decode_record_bytes`、`oxshogi::import_record_bytes`                                           | 最初に誤り無く復号できた文字コードを採り、誤りを落とす復号は無い。「画面で開けないが索引に入る」棋譜が索引から落ち、画面と揃う。形式を拡張子で決めるなら `decode_record_bytes` の後に形式の読み手を呼ぶ          |
| K6  | 読めなかった理由を文言にする                           | `search/read/diagnosis.rs`、`encoding.rs`（`describe`）                                                                                                 | converter（`ParseError`）        | `oxshogi::InvalidRecordBytesError`・`InvalidKakinokiError`・`InvalidCsaError`・`InvalidJkfError`         | 理由の種類が違うので `describe` と `unreadable_record` を書き直す。文言は obs-shogi が持つ                                                                                                                       |
| K7  | JKF を正規化する                                       | `kifu/commands.rs`（`normalize_jkf`）、`kifu/convert.rs`、`workspace/record.rs`（新規作成）                                                             | converter（`normalize`）         | **足りない**（1つの関数では無い）。`import_jkf` → `export_jkf` の往復で同じ欄が埋まる                    | 往復はコメントの末尾の空白を落とす。`normalize_jkf`・`convert_jkf_to_format` のコマンドはフロントから呼ばれていない                                                                                              |
| K8  | JKF を KIF に書く                                      | `kifu/convert.rs`、`workspace/record.rs`                                                                                                                | converter                        | `import_jkf` → `oxshogi::export_kif`                                                                     | 受け入れる違いの K1・K3・K4・K6・K7                                                                                                                                                                              |
| K9  | JKF を KI2 に書く                                      | 同上                                                                                                                                                    | converter                        | `import_jkf` → `oxshogi::export_ki2`                                                                     | K2                                                                                                                                                                                                               |
| K10 | JKF を CSA に書く                                      | `workspace/record.rs`（`spell_csa_for_viewer`）                                                                                                         | converter＋自前                  | `import_jkf` → `oxshogi::export_csa`                                                                     | 手のコメントを `'*` で書くので、`spell_csa_for_viewer` の手当てが要らない。K5・K6                                                                                                                                |
| K11 | JKF を整形した JSON に書く                             | `kifu/convert.rs`、`workspace/record.rs`                                                                                                                | converter の型＋serde_json       | `oxshogi::Jkf` の serde、または `export_jkf` を `to_string_pretty` に渡す                                | 見出しの順を保つ                                                                                                                                                                                                 |
| K12 | Tauri のコマンドで JKF を受ける・返す                  | `kifu/commands.rs`、`workspace/commands/kifu.rs`                                                                                                        | converter の型                   | `oxshogi::Jkf`                                                                                           | 受ける JSON の形は同じ（oxshogi の型の方が広い）。読めないのは手合割 `3`・`5`・`5_L`（新規作成）と 41 段より深い分岐。`FUSENSHO`・`FUSENPAI` の読み方が変わる（K7）                                              |
| K13 | 新規作成の本文を作る                                   | `workspace/record.rs`（`spell_new_kifu`・`spell_for_extension`）                                                                                        | converter                        | `import_jkf` → K8〜K11 の書き手                                                                          | 三枚落ち・五枚落ち・左五枚落ちが読めない（oxshogi#146。周2 を main に入れる前に片付ける）。K6                                                                                                                    |
| K14 | JKF の開始局面から局面を作る                           | `search/position/initial_position.rs`                                                                                                                   | converter＋shogi_core            | `import_jkf` が作る `Record::initial_position`                                                           | `preset` を `data` より先に見る                                                                                                                                                                                  |
| K15 | JKF の指し手を局面の指し手にする                       | `search/position/position_apply.rs`                                                                                                                     | converter                        | 木を読むなら要らない。手で作るなら `Position::create_move` と `Move::with_promote`                       | 無し                                                                                                                                                                                                             |
| K16 | 何も言っていない記録かを見る（索引に入れない判定）     | `kifu_reader.rs`（`says_nothing`）                                                                                                                      | converter の型＋自前             | **足りない**（obs-shogi に残る）。`Record::metadata`・`first`・`initial_position`、`Node::next` から組む | 判定を JKF の欄から木の欄へ書き直す                                                                                                                                                                              |
| K17 | 木の全部の手を辿る（索引）                             | `search/index/index_builder.rs`（`walk_sequence`）                                                                                                      | 自前                             | `Record::iter`、`Node::next`・`Node::branch`・`Node::position`                                           | `Node::position` は棋譜の開始局面から指し直すので、全ノードで呼ぶと手数の2乗になる。`Node::next`・`Node::branch` で辿り、`Position::do_move` で進める                                                            |
| K18 | 索引の位置（`tesuu`・`fork_pointers`）を作る           | `index_builder.rs`（`push_or_replace_fork`）、`search/types.rs`（`CursorLite`・`ForkPointer`）                                                          | 自前                             | `oxshogi::NodePath`、`Node::path`、`NodePath::ply`・`selections`                                         | 並びは同じ（手数の昇順、同じ手数を2つ持たない）。番号は `forkIndex = branch_index - 1`。空の変化も、今の索引と同じく番号を詰めない                                                                               |
| K19 | 局面の鍵（Zobrist）                                    | `search/position/position_key.rs`、`search/position/zobrist.rs`                                                                                         | 自前＋shogi_core                 | **足りない**（obs-shogi に残る）。`Position::board`・`color`・`hand`、`Board::at` から作る               | 升の添字が違う（shogi_core の `array_index` は `(筋 - 1) * 9 + (段 - 1)`、oxshogi の `Square::index` は9一が 0）。今と同じ添字に写し、shogi_core を dev-dependency に残して両方の鍵を比べるテストを書く          |
| K20 | SFEN を局面に読む                                      | `search/position/sfen_position.rs`（`partial_position_from_sfen`・`position_key_from_sfen`）。呼ぶのは `search/query_service.rs`、`book/walk.rs`、bench | 自前                             | `Position::from_sfen`                                                                                    | 読めない理由を返さない（`None`）。前置きの `position`・`startpos` を受けない。今の `SfenParseError` の文言を保つなら obs-shogi に残すか、理由を返す読み手を oxshogi に求める。`sfen_position.rs` を消すのは #881 |
| K21 | 平手の開始局面                                         | `initial_position.rs`、`sfen_position.rs`                                                                                                               | shogi_core                       | `Position::new`                                                                                          | 無し                                                                                                                                                                                                             |
| K22 | 開始局面を作れなかった誤りを索引の誤りに包む           | `search/index/build_report.rs`                                                                                                                          | converter                        | `jkf::InvalidJkfError` か各形式の誤り                                                                    | 失敗は木を読む所へ移る（推測）                                                                                                                                                                                   |
| K23 | 変化の数を数える（bench）                              | `src-tauri/benches/search_bench.rs`（`count_forks`）                                                                                                    | converter の型                   | `Record::iter` と `Node::has_branch`                                                                     | 無し                                                                                                                                                                                                             |
| T1  | バイト列を文字列にする（画面に開く、棋譜検索の見出し） | `workspace/record.rs`（`read_text_portable`）、`workspace/headers.rs`                                                                                   | kifu-text（`decode_kifu`）       | `oxshogi::decode_record_bytes`                                                                           | BOM の後ろがその文字コードで誤りを出すと `None`（kifu-text は候補を試す）。2つ目の BOM は oxshogi が除く                                                                                                         |
| T2  | バイト列が示す文字コード（BOM とエスケープ）           | `search/read/encoding.rs`（`Evidence::of`）                                                                                                             | kifu-text（`declared_encoding`） | `oxshogi::detect_declared_encoding`                                                                      | 返す型が `TextEncoding` になる                                                                                                                                                                                   |
| T3  | 候補の文字コードとその順                               | `kifu_reader.rs` のテスト                                                                                                                               | kifu-text（`KIFU_ENCODINGS`）    | `oxshogi::TextEncoding::CANDIDATES`                                                                      | 無し（同じ6つ、同じ順）                                                                                                                                                                                          |

### エンジン（Rust。周1 の #886）

obs-shogi に残すもの: プロセスを起こす・落とす、`CREATE_NO_WINDOW`、起こす前の確認（macOS の `launchable.rs`）、行の切り出しと長い行を切ること、書く行に `\n` を足すこと、バイト列を文字列にすること、待つ上限、読めない行の記録、エラーの種類への写し。

`usi` crate 0.6.2 から使う機能（全部 `engine/` の下）:

| #   | 機能                         | obs-shogi の使う所                                                                   | oxshogi                                                                              | 違い                                                                                                                                 |
| --- | ---------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| E1  | エンジンの1行を読む          | `child.rs`（本番はここだけ）                                                         | `oxshogi_usi::EngineCommand` の `FromStr`。本番では `UsiMachine::on_line` が中で読む | 知らない語で始まる行を、usi は `Ok(Unknown)`、oxshogi は `Err(UnknownCommand)` にする                                                |
| E2  | 読んだ行を状態機械へ渡す     | `child.rs`、`protocol.rs`、`usi_machine.rs`                                          | `oxshogi_usi::UsiMachine::on_line(&str)`                                             | 読んだ結果は渡せない（読めない行かを数えるなら、もう一度読む）。長すぎて切った行も oxshogi は読む                                    |
| E3  | `id` を読む                  | `usi_machine.rs`                                                                     | `oxshogi_usi::Id`                                                                    | 受け入れる違いの E3                                                                                                                  |
| E4  | `info` の欄を候補手に集める  | `candidates.rs`、`analysis/mate_search.rs`、`game/search.rs`、`analysis/analyzer.rs` | `oxshogi_usi::InfoField`                                                             | `Depth` と `SelDepth` が分かれる。`Nodes`・`Nps`・`HashFull`・`MultiPv` が `u64` になる（E1）                                        |
| E5  | 評価値の種類                 | `candidates.rs`、`mate_search.rs`                                                    | `Score { value: ScoreValue, bound }`                                                 | 値が `i64` になり、`Evaluation.value`（`i32`）へ写すときに丸めが要る。`mate +`・`mate -` は `MateWinning`・`MateLosing`              |
| E6  | `info string` を集める       | `usi_machine.rs`                                                                     | `InfoField::String`                                                                  | 受け入れる違いの E3                                                                                                                  |
| E7  | `bestmove` を読む            | `game/search.rs`、`usi_machine.rs`                                                   | `oxshogi_usi::BestMove`                                                              | 無し                                                                                                                                 |
| E8  | `go` の欄を組む              | `game/clock.rs`、`game/session.rs`、`analyzer.rs`、`mate_search.rs`                  | `oxshogi_usi::GoParams`（builder は無く、欄が `pub` で `Default` がある）            | 書く行は同じ                                                                                                                         |
| E9  | `go mate` の時間             | `mate_search.rs`                                                                     | `oxshogi_usi::MateLimit`                                                             | 無し                                                                                                                                 |
| E10 | 命令を1行に書く              | `protocol.rs`                                                                        | `oxshogi_usi::GuiCommand` の `Display`                                               | 無し                                                                                                                                 |
| E11 | 局面を `position` の行に書く | `protocol/search.rs` → `protocol.rs` → `usi_machine.rs`                              | `oxshogi_usi::UsiPosition`（`FromStr`・`from_sfen`）                                 | 書く前に SFEN と手を読み、読めなければ断る（受け入れる違いの E5）                                                                    |
| E12 | `setoption` を書く           | `usi_machine.rs`                                                                     | `oxshogi_usi::SetOption::new`                                                        | 作る時点で失敗しうる（名前が空、前後の空白、続く空白、語 `value` を含む名前）                                                        |
| E13 | `gameover`                   | `game/session.rs`、`protocol.rs`、`usi_machine.rs`                                   | `oxshogi_usi::GameResult`                                                            | 無し                                                                                                                                 |
| E14 | ログに載せる命令の要約       | `logging.rs`                                                                         | `GuiCommand`（`SetOption` は `.name()`）                                             | 無し                                                                                                                                 |
| E15 | エラーの表示                 | `logging.rs` のテスト                                                                | 要らない（oxshogi-usi はプロセスと入出力を持たない）                                 | テストの題材を替える                                                                                                                 |
| E16 | テストだけの使用             | `child.rs`、`logging.rs`、`protocol.rs`、`protocol/search.rs`                        | 上の行のとおり                                                                       | テストは局面に `"startpos"` を渡し、今は `position sfen startpos` という壊れた行を書いている。`UsiPosition` は断るので、テストを直す |

自前の `usi_machine.rs`・`usi_machine/declared.rs`・`option_line.rs` は、同じ名前の項目が `oxshogi_usi` のルートにある。

| obs-shogi                                                                                                                                                                                            | oxshogi                                                             | 違い                                                                                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 定数 `GONE`・`CLOSED`・`STALLED`                                                                                                                                                                     | `UsiMachineError::Closed(EngineEnd)` の `Display`                   | 文は同じ                                                                                                                                                                                                                                                     |
| `SearchLine`・`MateAnswer`（`read`）・`StopReply`・`Ticket`・`SearchId`・`Asked`・`Effect`                                                                                                           | `machine` の同じ名前                                                | `SearchLine` の中の型が `Vec<InfoField>` と `BestMove` になる。`MateAnswer` は `Answer(Checkmate)` と `Unreadable(String)`。`Effect` の `Named` の中身が `EngineInfo` になり、obs-shogi の型へ写す処理が要る                                                 |
| `UsiMachine` の `new`・`take_effects`・`end`・`is_searching`・`cannot_reach`・`unreachable_end`・`on_output_end`・`on_write_stalled`・`new_game`・`ponderhit`・`stop`・`drop_search`・`quit`・`kill` | 同じ名前                                                            | `cannot_reach` の返す型が `UsiMachineError` になる。`ponderhit` の断りが `NotPondering`（文は同じ）                                                                                                                                                          |
| `on_line(raw, parsed)`                                                                                                                                                                               | `on_line(&str)`                                                     | E2                                                                                                                                                                                                                                                           |
| `identify`                                                                                                                                                                                           | 同じ名前                                                            | 答えを待っている `usi` の数を数える（受け入れる違いの E6）                                                                                                                                                                                                   |
| `prepare(&[SetOptionValue])`                                                                                                                                                                         | `prepare(&[SetOption])`                                             | 確認中に呼ぶと `CheckGivenUp`                                                                                                                                                                                                                                |
| `check_value(name, value)`                                                                                                                                                                           | `check_value(SetOption)`                                            | 受け入れる違いの E6                                                                                                                                                                                                                                          |
| `game_over(GameOverKind)`                                                                                                                                                                            | `game_over(GameResult)`                                             | 無し                                                                                                                                                                                                                                                         |
| `search(String, ThinkParams)`                                                                                                                                                                        | `search(UsiPosition, GoParams)`                                     | E11                                                                                                                                                                                                                                                          |
| `closed_error(EngineEnd)`                                                                                                                                                                            | `UsiMachineError::Closed(end)`                                      | `EngineError` への写しは obs-shogi に残る                                                                                                                                                                                                                    |
| `is_mate(&ThinkParams)`                                                                                                                                                                              | `GoParams` の `mate` の欄が `Some` か                               | 無し                                                                                                                                                                                                                                                         |
| 状態機械が出すエラー                                                                                                                                                                                 | `UsiMachineError`（12 種）                                          | 起動の失敗の見せ方（`start_failure.rs`）が種類で分かれるので写す。停止系と `CheckGivenUp` は `Cancelled`、終了系と `Closed` は `CommunicationFailed`、`NoIdName` は `StartupFailed(NoIdName)`、`Refused`・`SearchNotEnded`・`NotPondering` は `InvalidState` |
| `DeclaredOptions`（`usi_machine/declared.rs`）                                                                                                                                                       | `UsiMachine` の中に同じものがある（非公開）                         | 長さの上限を数字の欄と知らない欄には当てない（受け入れる違いの E4）                                                                                                                                                                                          |
| `MAX_OPTIONS`・`MAX_DECLARED_BYTES`                                                                                                                                                                  | `oxshogi_usi::MAX_OPTIONS`・`oxshogi_usi::MAX_DECLARED_BYTES`       | 同じ値（512、1MiB）                                                                                                                                                                                                                                          |
| `OptionLineError`                                                                                                                                                                                    | `InvalidOptionLineError`（`InvalidUsiMessageError::Option` が包む） | `ValueTooLong` が無い                                                                                                                                                                                                                                        |
| `ParsedOption`（`dropped_vars`）                                                                                                                                                                     | **足りない**（無くても困らない）                                    | 捨てた選択肢の数は状態機械が数える                                                                                                                                                                                                                           |
| `parse_option_line`                                                                                                                                                                                  | `oxshogi_usi::OptionDefinition` の `FromStr` と `default_value`     | `spin` の数が `i64` になる。`i32::try_from` で入らない値を `None` にすれば今と同じ                                                                                                                                                                           |

移すときに直す obs-shogi の検査: `src-tauri/tests/layering.rs`（`only_the_option_line_parser_builds_engine_options` ほか）、`src-tauri/tests/no_retired_engine_handler_words.rs`。

### 定跡（Rust。周1 の #887）

obs-shogi に残すもの: ファイルを開くこと、読む前のファイルの大きさの上限（2GiB）、入力の長さの上限（256 字）、ハンドルの管理、Tauri コマンド、フロントへ渡す型（`BookMove`・`BookLine` など。oxshogi の型は serde を持たない）、失敗の文面、ログ。

| #             | 機能                                                     | obs-shogi の使う所（`book/` の下）                                      | oxshogi                                                                                  | 違い                                                                                                                                                                                |
| ------------- | -------------------------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1            | USI の指し手の文字列を指し手にする                       | `usi_move.rs`（`to_core_move`）                                         | `Position::create_move_by_usi`                                                           | 受ける形が広い（小文字の打つ駒、5字目より後ろの余分な字）                                                                                                                           |
| B2            | 局面を1手進める                                          | `walk.rs`                                                               | `Position::do_move`（`oxshogi_book::walk` の中）                                         | 合法かを見て止まる（受け入れる違いの B2）                                                                                                                                           |
| B3            | 手番を取る                                               | `walk.rs`                                                               | 要らない                                                                                 | 無し                                                                                                                                                                                |
| B4            | 進めた局面を定跡の鍵にする                               | `walk.rs`、`sfen/key.rs`（`to_book_key_after_walk`）                    | `oxshogi_book::BookKey::from_position`                                                   | 鍵の文字列は同じ                                                                                                                                                                    |
| B5            | 辿り始めの局面を作る                                     | `walk.rs`（`start_position`）                                           | `BookKey::to_position`                                                                   | 無し                                                                                                                                                                                |
| B6・B7        | テストで shogi_core と突き合わせる                       | `sfen/key.rs`・`usi_move.rs`・`walk.rs` のテスト                        | oxshogi-book に同じテストがある                                                          | obs-shogi から消える                                                                                                                                                                |
| B8            | 定跡の局面の鍵の型                                       | `sfen/key.rs`（`BookKey`）                                              | `oxshogi_book::BookKey`                                                                  | 無し                                                                                                                                                                                |
| B9            | フロントから来た局面を鍵にする                           | `sfen/key.rs`（`to_book_key`）                                          | `oxshogi_book::BookKey` の文字列からの変換（`FromStr`）                                  | 受ける範囲が広い（受け入れる違いの B1）。長さの上限は無い。失敗は `InvalidBookKeyError` の6種類で、日本語の文は付かない                                                             |
| B10           | 定跡ファイルの局面の行を鍵にする                         | `sfen/key.rs`（`to_book_key_in_file`）                                  | `read_yaneuraou_db` の中                                                                 | B9 と同じ                                                                                                                                                                           |
| B11・B12・B13 | 盤・持ち駒・駒の数の検査と正規化                         | `sfen/board.rs`・`sfen/hands.rs`・`sfen/counts.rs`                      | `Position::from_sfen`・`Position::sfen`、`oxshogi::Hand`                                 | 段ごとの理由は返らない。`0P` と先頭が 0 の枚数を受ける                                                                                                                              |
| B14           | 入力の長さの上限（256 字）                               | `sfen/key.rs`                                                           | **足りない**（obs-shogi に残す）                                                         | —                                                                                                                                                                                   |
| B15〜B17      | `.db` を全部展開して読む、収録局面の数、捨てた欄の数     | `yaneuraou_db/expand.rs`（`YaneuraouDbReader`）                         | `oxshogi_book::read_yaneuraou_db` と `ExpandedBook`（`len`・`dropped_fields`）           | 局面1つの大きさの見積もりが 330 から 350 バイトになり、上限（7GiB）に当たる局面の数が約 5.7% 減る。捨てた欄の内訳は返らない。ログを出さない                                         |
| B18           | 局面を引く                                               | `yaneuraou_db/expand.rs`（`lookup`）                                    | `Book::get`、`BookReader::find`                                                          | 載っていなければ `None`。obs-shogi の側で空の `Vec` に直せば、フロントへ返る値は同じ                                                                                                |
| B19           | 1行の長さと展開の大きさの上限                            | `yaneuraou_db/limits.rs`                                                | `DbLimits`、`BookError::TooLarge`                                                        | 文面の数字だけが少し変わる                                                                                                                                                          |
| B20           | 読む前のファイルの大きさの上限（2GiB）                   | `yaneuraou_db/limits.rs`（`MAX_FILE_BYTES`）                            | **足りない**（obs-shogi に残す）                                                         | —                                                                                                                                                                                   |
| B21〜B23      | `.db` の行・指し手の行を読む、同じ指し手をまとめる       | `yaneuraou_db/lines.rs`・`moves.rs`・`dedup.rs`                         | `read_yaneuraou_db` の中（非公開）                                                       | 無し                                                                                                                                                                                |
| B24           | 読めない行の診断                                         | `yaneuraou_db/diagnose.rs`                                              | `BookError::InvalidDbLine`・`NoPositions` ほか                                           | 行の抜き書きが 120 字から 64 字になる（受け入れる違いの B4。今の文面を保つ）                                                                                                        |
| B25           | 途中で切れた定跡の検査                                   | `yaneuraou_db/expand.rs`                                                | `BookError::Truncated`                                                                   | 無し                                                                                                                                                                                |
| B26           | 最後の行が改行で終わらないことの記録                     | `yaneuraou_db/expand.rs`                                                | `ExpandedBook.last_line_terminated`                                                      | ログは obs-shogi で出す                                                                                                                                                             |
| B27〜B29      | `.ybb` を開く、局面の数、引く                            | `yaneuraou_ybb.rs`                                                      | `oxshogi_book::YaneuraouYbb`（`new`・`position_count`・`find`）                          | 索引の並びの崩れで `NotSorted` を返す（受け入れる違いの B3）。引くのが `&mut self` なので、`Mutex<File>` は呼び出し側に移る                                                         |
| B30・B31      | 16 ビットの指し手を USI にする、局面を 32 バイトに詰める | `yaneuraou_ybb.rs`（`usi_of_move16`・`pack`）                           | `YaneuraouYbb` の中（非公開）                                                            | 駒落ちの局面で同じに詰まるかは見ていない                                                                                                                                            |
| B32・B33      | 候補手の先を辿る、辿った結果の型と上限（64 手）          | `walk.rs`（`walk_lines`・`BookLine`・`BookWalkStop`・`MAX_WALK_PLIES`） | `oxshogi_book::walk`                                                                     | 読み手を `&mut` で受ける。結果の型は serde を持たず、`BookWalkStop` は `#[non_exhaustive]`                                                                                          |
| B34           | 辿れない線のログ                                         | `walk.rs`（`log_broken_moves`）                                         | **足りない**（obs-shogi に残す）                                                         | 値の `BrokenMove` から組める                                                                                                                                                        |
| B35           | 形式によらず引く trait                                   | `book/reader.rs`（`BookReader`）                                        | `oxshogi_book::BookReader`                                                               | obs-shogi は `lookup(&self)` が空の `Vec`、oxshogi は `find(&mut self)` が `Option<BookEntry>`。`&Book` には実装が無い（開いた定跡を `Arc` で同時に引くなら、obs-shogi の側で包む） |
| B36・B37      | 候補手の型、開いた定跡・形式・入力の型                   | `book/types.rs`、`reader.rs`（`OpenedBook`）                            | `oxshogi_book::BookMove`。ほかは **足りない**（アプリの境界の型として obs-shogi に残る） | `BookMove` の欄は同じ                                                                                                                                                               |

`oxshogi-book` の `BookError`・`InvalidBookKeyError`・`InvalidYbbError`・`ExpandedBook`・`BookWalkStop` は `#[non_exhaustive]`。obs-shogi のエラーの種類へ写すときは残りの場合の分岐が要り、oxshogi が理由を足すとそこへ黙って入る。

### フロント（周3 の #882・#883・#885）

oxshogi の JS の名前は `oxshogi` パッケージ（oxshogi-wasm）のもの。**値の形が全部変わる。** 手番 `0/1` → `"black"/"white"`、駒 `"FU"` → `"pawn"`、升 `{x,y}` → `{file,rank}`。値の形は 0 周の #948 で obs-shogi の型に寄せ、周3 では変換の1か所だけを替える。

**棋譜を読む・書く**

| #    | 機能                                              | 今のライブラリと名前                             | obs-shogi の使う所                                     | oxshogi                                                                                                   | 違い                                                                                                                   |
| ---- | ------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 1    | 棋譜の形式を判定する                              | tsshogi `detectRecordFormat`・`RecordFormatType` | `entities/kifu/api/parse.ts`                           | `detectRecordFormat`（値は `"KIF"` などの文字列）。判定と読みを1回で行う `importRecord` もある            | enum の参照を文字列に替える                                                                                            |
| 2    | KIF・KI2・CSA を読む                              | tsshogi `importKIF`・`importKI2`・`importCSA`    | `parse.ts`                                             | `importKIF`・`importKI2`・`importCSA`。返り値は `ImportedRecord`（`.record`・`.cursor`・`.skippedLines`） | 読めないと**例外を投げる**（tsshogi は `Error` を返す）。`readCsaEventAsEvent` は要らなくなる。受け入れる違いの F6・F7 |
| 3    | JKF を読む                                        | tsshogi `importJKFString`                        | `parse.ts`                                             | `importJKFString`                                                                                         | 受け入れる違いの F2・F3                                                                                                |
| 4    | 版を JKF にする                                   | tsshogi `exportJKF`                              | `parse.ts`                                             | `exportJKF`                                                                                               | `same` を升の値で比べて書く                                                                                            |
| 5・6 | JKF の表記を揃える、足した1手に相対表記を書き足す | json-kifu-format `Normalizer`                    | `parse.ts`、`entities/kifu/lib/applyMoveWithBranch.ts` | 要らない（`exportJKF` が全部の手に書く）                                                                  | 無し                                                                                                                   |
| 7    | JKF の型                                          | json-kifu-format `IJSONKifuFormat` ほか          | `entities/kifu/model/jkf.ts` で別名にして再輸出        | `JKF`・`JKFMove`・`JKFMoveWithForksAndInfo` ほか                                                          | 欄の多くが `\| null` を許す。盤が配列とオブジェクトの合併なので、添字で引く前に絞る                                    |

Rust から読んだ本文を tsshogi で JKF にする所が3つある（ファイルを開く `entities/file-tree/model/provider.tsx` の `parseKifuContentToJKF`、取り込みの下見 `features/create-file/model/useKifuImportDraft.ts`、局面検索の棋譜の写し `features/position-search/model/kifuCache.ts`）。#882 でこの3つも oxshogi の読み手にする。

**再生器（`JKFPlayer`）**

| #   | 機能                                       | 今のライブラリと名前                              | obs-shogi の使う所                                                                        | oxshogi                                                                                                                                                                          | 違い                                                                                                                                                                            |
| --- | ------------------------------------------ | ------------------------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 8   | 再生器を作り、手数と分岐の選択の位置へ動く | `new JKFPlayer`・`goto`                           | `entities/kifu/lib/buildPlayer.ts`（呼ぶ所 16）                                           | 版を持ち続け、`new RecordCursor(record)`。位置へは `record.findNode(path)` と `cursor.gotoNode(record, node)`。位置は `NodePath` = `{ ply, selections: [{ ply, branchIndex }] }` | `forkIndex` は `branchIndex - 1`。`findNode` は着いた一番深いノードと `missing`（理由）を返す。`goto` のように黙って止まらない                                                  |
| 9   | 本譜の末端へ動く                           | `goto(getMaxTesuu())`                             | `buildPlayer.ts`（`playerAtMainLineEnd`）                                                 | `cursor.goto(record, Infinity)`、`resetAllBranchSelection`                                                                                                                       | 末端へ動いても `goto` は `false` を返す                                                                                                                                         |
| 10  | 1手進む・戻る                              | `forward`・`backward`                             | `advanceWithPlan.ts`、`provider.tsx` ほか                                                 | `cursor.goForward(record)`・`cursor.goBack(record)`                                                                                                                              | oxshogi は読んだ手を確認せずに指すので、壊れた棋譜でも先へ進める（推測）                                                                                                        |
| 11  | 変化へ降りて1手進む                        | `forkAndForward(i)`                               | `advanceWithPlan.ts`、`applyMoveWithBranch.ts`                                            | `goForward` の後に `switchBranchByIndex(record, i + 1)`                                                                                                                          | 番号が1ずれる                                                                                                                                                                   |
| 12  | 分岐の計画に沿って進む                     | 自前の `advanceWithPlan`                          | `advanceWithPlan.ts` ほか                                                                 | `RecordCursor` が分岐点ごとの選択を持つ。選択の全部は `cursor.moves(record)`                                                                                                     | 今の計画は実在しない変化を黙って捨てて本譜へ進む。oxshogi では `findNode` が `missing` を返すので、黙って捨てる振る舞いを残すなら JS に置く                                     |
| 13  | 今の位置を表す値                           | `tesuu`・`getForkPointers()`・`getTesuuPointer()` | `entities/kifu/lib/playerCursor.ts` ほか                                                  | `cursor.current`（`NodeId`）、`record.nodePath(node)`、`record.node(node).ply`                                                                                                   | **`NodeId` は読み直した版では別のノードになる。** 読み直しても同じ所を指す鍵（索引の位置、ノートの `faceKey`、研究局面）は `NodePath` にする。`tesuuPointer` の文字列は無くなる |
| 14  | 本譜の手数                                 | `getMaxTesuu()`                                   | `cursorView.ts` ほか                                                                      | `cursor.length(record)`                                                                                                                                                          | 同じ数になるかは見ていない                                                                                                                                                      |
| 15  | 線の手の欄（手・コメント・消費時間）       | `currentStream`・`kifu`・`getMove`・`getComments` | `readableMove.ts`、`recordStart.ts`、`streamRows.ts`・`kifuView.ts` ほか                  | `record.node(id)` の `NodeView`、`cursor.moves(record)`、`cursor.movesBefore(record)`、`record.lineThrough(path)`                                                                | コメントは1つの文字列（JKF は行の配列）                                                                                                                                         |
| 16  | 今の局面（盤・持ち駒・手番）               | `player.shogi` の `board`・`hands`・`turn`・`get` | `cursorView.ts`、`provider.tsx`、`kifuView.ts`、`buildPreviewData.ts`、`startPosition.ts` | `cursor.position` を `positionFromSFEN` に渡し、`PositionView`                                                                                                                   | 盤は 81 要素で添字は `(段-1)*9+(9-筋)`。持ち駒は種類ごとの枚数                                                                                                                  |
| 17  | 今の局面の SFEN                            | shogi.js `toSFENString(n)`                        | `cursorView.ts`、`recordBook.ts`、`startPosition.ts`、`provider.tsx`                      | `cursor.sfen`・`cursor.position`・`record.initialSfen`                                                                                                                           | 手数の欄: 今は n 手目で n、開始局面で 1。`cursor.sfen` は1ずれ、`cursor.position` は常に 1。エンジンへ渡す `currentSfen` の手数の欄が変わる                                     |
| 18  | 1手指して戻す（足す手を試す）              | `JKFPlayer.doMove`・`undoMove`                    | 移し済み（`applyMoveWithBranch.ts` は `legalMovesFrom`・`legalDropsOf`）                  | `isValidMove(sfen, move)`・`doMove(sfen, move)`                                                                                                                                  | 行き所の無い駒・成れない成りも合法手の答えから断る                                                                                                                              |
| 19  | 手の表記（`☗７六歩`、投了など）            | `JKFPlayer.moveToReadableKifu`                    | `readableMove.ts`（呼ぶ所 9）                                                             | `record.nodeDisplayText(node)`、`LineRowView.displayText`、`formatMove`、`formatSpecialMove`                                                                                     | 受け入れる違いの F1                                                                                                                                                             |
| 20  | 駒種の漢字                                 | `JKFPlayer.kindToKan`                             | `entities/position/lib/toKan.ts`                                                          | **足りない**（0.3.0 で `pieceTypeToStringForBoard` が入った。乗り換えは未）                                                                                                      | JS の 14 行の表で済ませるか、oxshogi に求める                                                                                                                                   |

**局面と合法手**

| #   | 機能                                 | 今のライブラリと名前                                            | obs-shogi の使う所                                    | oxshogi                                                                             | 違い                                                                                                                                                          |
| --- | ------------------------------------ | --------------------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 21  | 合法手の一覧                         | shogi.js `getMovesFrom`・`getDropsBy`・`isCheck` ほか           | 移し済み（`shared/lib/shogi/legalMoves.ts`）          | `listLegalMoves(sfen)` を JS で絞る。詰みの判定だけなら `isCheckmate`               | 合法の決め方は同じ                                                                                                                                            |
| 22  | 成れるか・成らねばならないか         | `Normalizer.canPromote`、shogi.js `Piece.canPromote` ほか       | `legalMoves.ts`（移し済み）、`applyMoveWithBranch.ts` | `listLegalMoves` の結果（成る手と成らない手の両方があれば任意、成る手だけなら必須） | 無し（推測）                                                                                                                                                  |
| 23  | 手番を反転する                       | shogi.js `Piece.oppositeColor`                                  | `positionDraft.ts` ほか                               | **足りない**（JS の1行で足りる）                                                    | —                                                                                                                                                             |
| 24  | 手合割から局面を作る                 | shogi.js `new Shogi({ preset })`                                | `entities/position/lib/positionDraft.ts`              | `initialPositionTypeToSFEN(type)` と `positionFromSFEN`                             | 手合割の名前が違う（JKF の `"HIRATE"` と oxshogi の `"standard"`）。JKF の名前から引く関数は**足りない**（0.3.0 で `jkfPresetToSFEN` が入った。乗り換えは未） |
| 25  | SFEN から局面を作る                  | shogi.js `initializeFromSFENString`                             | `positionDraft.ts`、`buildPreviewDataFromSfen.ts`     | `positionFromSFEN`（読めなければ `undefined`）、`isValidSFEN`                       | 駒の数は見ないので、`exceedsPieceSupply` は JS に残す                                                                                                         |
| 26  | 局面の値から SFEN を作る             | shogi.js `new Shogi({ preset: "OTHER", data })`・`toSFENString` | `positionDraft.ts`                                    | **足りない**（0.3.0 で `positionToSFEN` が入った。乗り換えは未）                    | `editPosition` を升ごとに当てれば作れるが、1升ごとに SFEN を読み直す                                                                                          |
| 27  | 指定した側の玉に王手がかかっているか | shogi.js `isCheck(color)`                                       | 移し済み（`shared/lib/shogi/ruleViolations.ts`）      | `listRuleViolations(sfen)` の `checkIgnored`                                        | 二歩・行き所の無い駒・駒の無い盤も同じ関数が返すので、`inspectPosition` の4つの検査が1つにまとまる                                                            |
| 28  | 詰み・千日手・トライなどの判定       | tsshogi `Record`・`repetition`・`perpetualCheck` ほか           | 移し済み（`entities/game/lib/gameOutcome.ts`）        | `importUSI` で版とカーソルを作り、`cursor.judgeGameOutcome(rules)`                  | 見る順は同じ                                                                                                                                                  |
| 29  | 入玉宣言の判定                       | tsshogi `judgeJishogiDeclaration`                               | `entities/game/lib/jishogiDeclaration.ts`             | `judgeJishogiDeclaration(rule, sfen, color)`                                        | 引数が `Position` から SFEN になる。読めない SFEN で投げる                                                                                                    |

**USI と表記**

| #   | 機能                                                               | 今のライブラリと名前                            | obs-shogi の使う所                                                                       | oxshogi                                                                                               | 違い                                                                                                        |
| --- | ------------------------------------------------------------------ | ----------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 30  | USI の文字列を手にする                                             | 自前の `fromUsiMove`、tsshogi `createMoveByUSI` | `entities/game/lib/usiMove.ts`、`checkSequence.ts`、`gameOutcome.ts`、`searchComment.ts` | `createMoveByUSI(sfen, usi)`                                                                          | 今は手番でない側の駒なら `null`。oxshogi は手番を見ない見込み（推測）。後の `append` の合法の確認で弾かれる |
| 31  | 手を USI にする                                                    | 自前の `toUsiMove`                              | `usiMove.ts`                                                                             | `formatUSIMove(move)`                                                                                 | 無し                                                                                                        |
| 32  | 棋譜の開始局面から今の手までの USI の列                            | 自前の `lineUsiMoves`                           | `usiMove.ts`                                                                             | `cursor.movesBefore(record)` と `formatUSIMove`、または `cursor.getUSI(record)`・`record.usiAt(path)` | 特殊な手の扱いは見ていない                                                                                  |
| 33  | USI の手順を、手ごとの表記と手番の列にする（読み筋・定跡・詰み筋） | tsshogi `Record.newByUSI` ほか                  | `shared/lib/shogi/moveText.ts`                                                           | `importUSI` の版で `record.lineThrough({ ply: 0, selections: [] })`                                   | 読めない手順は投げる                                                                                        |
| 34  | 局面から手を指して進める                                           | tsshogi `Position.newBySFEN`・`doMove` ほか     | `shared/lib/shogi/checkSequence.ts`、`features/game-record/lib/searchComment.ts`         | `parseUSIPV`、`doMove`、`positionFromSFEN(sfen).checked`                                              | 手ごとに SFEN を読み直すので遅い見込み（測っていない）                                                      |
| 35  | KIF の指し手の欄の文字列                                           | tsshogi `formatKIFMove`                         | `searchComment.ts`                                                                       | `formatKIFMove(move, { prev })`                                                                       | 無し                                                                                                        |

**値の型とテストだけで使うもの**

| #   | 機能                                             | 今のライブラリと名前                                                      | oxshogi                                                       | 違い                                                         |
| --- | ------------------------------------------------ | ------------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------ |
| 36  | 手番                                             | `Color`（`shared/lib/shogi/values.ts`。`Black = 0`）、tsshogi `Color`     | `Color`（`"black"` / `"white"`）                              | `Color.Black` が `0` で偽になる罠が消える                    |
| 37  | 駒種                                             | `Kind`・`RawKind`（`shared/lib/shogi/values.ts`。`"FU"` …）               | `PieceType`（`"pawn"` …）、駒は `{ color, type }`             | 駒の画像の対応などの表を替える                               |
| 38  | 盤から作る候補手                                 | `BoardMove`（`shared/lib/shogi/values.ts`。値は shogi.js `IMove` と同じ） | `Move`                                                        | `from: {x,y}` が `{file,rank}` か打つ駒の種類になる          |
| 39  | CSA から再生器を作る（テスト）                   | `JKFPlayer.parseCSA`                                                      | `importCSA`                                                   | 無し                                                         |
| 40  | 盤から1手ずつ入れて表記を読む（テスト）          | `JKFPlayer.fromShogi`・`inputMove`                                        | `new Record(sfen)`、`record.append`、`record.nodeDisplayText` | F1                                                           |
| 41  | `Record#append` の呼ばれた回数を数える（テスト） | tsshogi `Record` の `vi.spyOn`                                            | `Record.prototype.append`                                     | oxshogi の `append` は新しい版を返すので、数える対象が変わる |

**編集の種類ごとの版の操作（#883）**

| 編集                         | 今の入口                                                                       | oxshogi                                                                                            | 違い                                                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 指す                         | `provider.tsx` の `makeMove` → `applyMoveWithBranch`                           | `record.append(cursor, move, options)`                                                             | 受け入れる違いの F4（終局の後の手は obs-shogi の側で断る）                                               |
| 分岐の入れ替え               | `swapBranchesInKifu`（`branchEdit.ts`）                                        | `record.swapWithNextBranch(node, cursor)`・`swapWithPreviousBranch`                                | 分岐の選択はノードと一緒に動く                                                                           |
| 分岐の削除                   | `deleteBranchInKifu`（`branchEdit.ts`）                                        | 直接は無い。一時のカーソルを `gotoNode` で置き、`record.removeCurrentMove(cursor)`                 | 利用者のカーソルの置き直しは JS に残る                                                                   |
| コメント                     | `setCommentsByCursorInKifu`（`comment.ts`）                                    | `record.setComment(node, comment)`                                                                 | 同じ中身でも新しい版を返すので、`sameCommentLines` の判定を JS に残す                                    |
| 見出し                       | `provider.tsx` の `rewriteHeader`                                              | `record.setMetadata(metadata)`                                                                     | 形が `{ standard: [[英語のキー, 値]], custom: [[キー, 値]] }` になる。日本語のキーとの変換は**足りない** |
| 消費時間を書く（対局の記録） | `recordBook.ts`                                                                | `record.setElapsedMs(node, elapsedMs)`                                                             | 受け入れる違いの F5                                                                                      |
| 対局の記録の1手              | `recordBook.ts` の `appendDecidedMove`・`appendRecordEnding`、`recordStart.ts` | `createMoveByUSI` → `append` → `setElapsedMs` → `setComment`。書き始めは `new Record(initialSfen)` | 1手で版を3〜4回作る（複製は安い）                                                                        |

「同じ棋譜か」を参照（`===`）で比べる所は5つ（`entities/game/model/reducer.ts` の `jkf_restored`・`write_failed`、`entities/game/model/provider.tsx` の `loadedJkfRef`、`app/providers/bridges/GameFileTreeBridge.tsx` の `loadedJkfDataRef`、`features/game-record/ui/GameRecordBridge.tsx` の `shown.jkf`）。oxshogi の版は編集のたびに新しいオブジェクトになり、同じ版は `===` で同じなので、形はそのまま使える。ただし中身が変わらない編集でも新しい版になるので、「変わらなければ置き換えない」判定（`sameCommentLines`、`provider.tsx` の `moved`）は JS に残す。

### oxshogi に足りないもの

| 何                                                                                                               | 要る所                                                                      | 扱い                                                                                                               |
| ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| JKF の読み手の手合割 `3`・`5`・`5_L`・`7_L`・`7_R`                                                               | 新規作成（K13）                                                             | **周2 を main に入れる前に片付ける。** oxshogi#146。間に合わなければ、新規作成が手合割の局面（`data`）を付けて送る |
| 理由を返す SFEN の読み手                                                                                         | 局面検索と定跡の失敗の文面（K20、受け入れる違いの B4）                      | oxshogi#147。0.3.0 で `Position::parse_sfen` として入った。乗り換えるまでは obs-shogi に今の SFEN の検査を残す     |
| `FUSENSHO`・`FUSENPAI` を不戦勝・不戦敗と読む                                                                    | 保存（受け入れる違いの K7）                                                 | oxshogi#146                                                                                                        |
| JKF の正規化を1回で                                                                                              | K7                                                                          | 往復で済むので無くてよい                                                                                           |
| serde の付いた定跡の型、`&Book` への `BookReader`                                                                | B33・B35・B36                                                               | obs-shogi の側の型で包む                                                                                           |
| 読めない行だったかを返す `on_line`                                                                               | E2                                                                          | oxshogi#150。無ければ同じ行をもう一度読む                                                                          |
| 駒種の漢字、手合割の名前から SFEN、局面の値から SFEN、見出しのキーの変換、ノードを指して消す、分岐点の兄弟の一覧 | フロントの 20・24・26、見出しと分岐の削除の編集、棋譜の一覧の分岐のメニュー | JS で作れる。oxshogi#148（漢字・見出しのキー・SFEN）と oxshogi#149（ノードを指して消す・兄弟の一覧）に求めた       |

## この文書を消すとき

最後の周（周3）が main に入り、#885 が閉じたら、1つの PR で次を消す。

- この文書
- `.github/workflows/ci.yml` の `on.push.branches` の `migration/**`
- `CONTRIBUTING.md` の「移行用のブランチ（例外）」の節と、`editSaveRoundTrip` の行の移行の文
- 自動の比べの5（converter と tsshogi で新しい本文を読むテスト）は、最後の周を載せた安定版を1つ出した後に消す（#885 の範囲）
