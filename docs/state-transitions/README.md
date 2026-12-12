# 状態遷移表

**状態 × イベント**を先に列挙し、**セルは必ず埋める**——遷移を書くか、起きない／変わらないの
印を置く。埋めた上で、踏むテストがあるセルに ✓ を付ける。**印の無いセルが未検証の経路。**
手順は `/gl-kit:state-transition-table`。

**画面から入るなら `docs/spec/` が先。** あちらは「その画面で何ができて、何ができないか」を
書いた読み物で、状態の網羅はこちらへリンクしている。この表は網羅を担い、画面の説明を持たない。

## 表の階層

上の表ほど粒度が粗く、セルから下の表を参照する。**セルの中身を書ききれないと感じたら、
そこが下の表を分けるべき境目。**

```text
L0  app.md                    アプリ全体。どのスライスに委譲されるかだけを書く
      │
L1    ├─ engine.md            エンジンプロセスの起動・停止（外部プロセスを列に持つ）
      ├─ analysis.md          解析セッション（Rust 側のセッションを列に持つ）
      ├─ file-tree.md         ツリーとファイル操作
      ├─ game.md              棋譜の読み込み・移動・編集（カーソルと分岐計画）
      ├─ game-session.md      対局の進行（Rust。エンジンの USI 状態を列に持つ）
      ├─ search.md            インデックスと検索（**Rust 側**。ディスクのキャッシュを列に持つ）
      ├─ updater.md           更新の確認と適用（ディスク上のアプリの実体を列に持つ）
      └─ study-positions.md   （未作成）研究局面の読み書き

L2    engine-position-sync.md  局面の送信。L1 の analysis と engine の両方をまたぐ
L2    position-search-view.md  局面検索の**画面**。L1 の search の結果を出す側だけを扱う
L2    inline-name-editor.md    名前の入力欄。L1 の file-tree の中だけを扱う
L2    board-orientation.md     盤の向き。盤に載っている棋譜とツリー側のパスのずれが軸
L2    position-editor.md       初期局面を組むタブ。L1 の file-tree の「作る」側だけを扱う
L2    dock-tabs.md             ドックのタブ。L1 の analysis の上に「どのタブを見ているか」を重ねる
L2    mate-search.md           詰み探索の画面側。L1 の analysis と表の持ち主を取り合う
L2    engine-pool.md           待機中のエンジンのプロセスと貸し出し（Rust）。engine と mate-search と game-session の下にある
L2    book-view.md             定跡ビュー。引くのが非同期で盤が待たないことが軸
L2    engine-preset-dialog.md  プリセット編集の下書きと取得。当てる元の値と、いま待っている取得が軸
L1    engine-standardization.md  エンジンの状態（画面の語）。これから満たす表で、engine と analysis を1語へまとめる

横断  failure-surfacing.md     失敗が最終的にどこへ出るか。L0〜L2 のどの表からも参照される
横断  branch-index.md          分岐を指す値の分類。スライスの状態機械ではなく、値が取りうる形の表

判定  book-key-failures.md     book_key_or_reason の検査の順序 × 入力の形
判定  yaneuraou-db-parse.md    .db の読み取り。行の種類 × パーサの状態
判定  verify-gate-decision.md  verify-gate の段階 × コマンドの形
判定  presets-file.md          プリセットのファイルの読み込み（版・壊れ方）× 書けるか
判定  keybindings-file.md      キーの割り当てのファイルの読んだ段 × 起きたこと。続けて打つキー
判定  option-binding.md        評価関数・定跡の流し先（エンジンの申告 × 選んだもの）
```

`branch-index.md` だけ粒度が違う。スライスの状態ではなく**1つの値が取りうる形**を軸にしている。
「棋譜がどの状態にあるか」は [game.md](game.md)、
「`BranchIndex` にどの値が入りうるか」は `branch-index.md` が持つ。

「判定」の表はさらに粒度が違う。アプリの状態ではなく、**1つの関数 / 1つの hook が
入力をどの分岐へ落とすか**を軸にしている。先に置いた検査が後ろの分岐を覆い隠す形の穴を、
セルの重なりとして見るために作った。

## いま何が書けているか

| 表                                                 | 状態      | 備考                                                                                                                                    |
| -------------------------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| [app.md](app.md)                                   | ✅        | L0                                                                                                                                      |
| [engine.md](engine.md)                             | ✅        | 外部プロセスを列に持つ                                                                                                                  |
| [analysis.md](analysis.md)                         | ✅        | Rust の席を列に持つ。**✓ を使わない**（網羅は表末尾の「埋まっていないセル」）                                                           |
| [file-tree.md](file-tree.md)                       | ✅        |                                                                                                                                         |
| [engine-position-sync.md](engine-position-sync.md) | ✅        | 既存。issue #120 の産物                                                                                                                 |
| [failure-surfacing.md](failure-surfacing.md)       | ✅        | どの失敗がどこへ出るかの一覧（F 番号の採番元）                                                                                          |
| [inline-name-editor.md](inline-name-editor.md)     | ✅        | `file-tree.md` の下。入力欄の中だけを扱う                                                                                               |
| [branch-index.md](branch-index.md)                 | ✅        | 値の分類表。スライスの状態機械ではない                                                                                                  |
| [book-key-failures.md](book-key-failures.md)       | ✅        | 判定表。`book_key_or_reason` の検査の順序                                                                                               |
| [yaneuraou-db-parse.md](yaneuraou-db-parse.md)     | ✅        | 判定表。`.db` の行の種類 × パーサの状態。一次資料の表を持つ                                                                             |
| [verify-gate-decision.md](verify-gate-decision.md) | ✅        | 判定表。`verify-gate` の段階                                                                                                              |
| [presets-file.md](presets-file.md)                 | ✅        | 判定表。プリセットのファイルの版・壊れ方 × 書けるか。**書き込みを失敗させるセルは未検証**                                               |
| [keybindings-file.md](keybindings-file.md)         | ✅        | 判定表。キーの割り当てのファイルの読んだ段と印 × 起きたこと、続けて打つキー。**書く列は第4の刻み（#774）で埋める**                   |
| [engine-pool.md](engine-pool.md) | ✅ | Rust 側。待機中のプロセスと貸し出し。セルごとに `pool.rs` と `mate_search.rs` のテスト |
| [mate-search.md](mate-search.md) | ✅ | 詰み探索の画面側。**✓ を使わない**（網羅は表末尾の「埋まっていないセル」）。Rust の側は `engine.md` の Q3×L6・Q4×L6 |
| [engine-preset-dialog.md](engine-preset-dialog.md) | ✅        | プリセット編集の下書きと取得（`presetDialogReducer`）。セルごとに reducer のテスト                                                      |
| [engine-standardization.md](engine-standardization.md) | 未実装    | エンジンの状態（画面の語）。**これから満たす表**で、全セルが未検証                                                                     |
| [option-binding.md](option-binding.md)             | ✅        | 判定表。評価関数・定跡の流し先をエンジンの申告から決める。実機の申告が無い行は1行の申告で踏む（表の末尾）                               |
| [game.md](game.md)                                 | ✅        | `cursor.forkPointers` と `branchPlan` の食い違いが軸                                                                                    |
| [game-session.md](game-session.md)                 | ✅        | Rust 側。人間だけの経路は固定済み。**エンジンの実プロセスを要するセルは未検証**                                                         |
| [search.md](search.md)                             | ✅        | **Rust 側**。ディスクのキャッシュを列に持つ                                                                                             |
| [position-search-view.md](position-search-view.md) | ✅        | `search.md` の画面側。選択・ホバー・焦点の3つを揃える                                                                                   |
| [board-orientation.md](board-orientation.md)       | ✅        | 合図は game の `loadedAbsPath` と `boardSeq` の組。ツリー側の `activeKifuPath` / `selectedNode` とのずれが軸                            |
| [position-editor.md](position-editor.md)           | ✅        | 初期局面を組むタブ。Esc の優先順と「組みかけ」の扱いが軸。**未検証はこの4つ**（保存先が消える／作成中の Esc／インポートで作成／盤の鍵盤操作） |
| [updater.md](updater.md)                           | ✅        | ディスク上のアプリの実体を列に持つ。**未検証は実プロセスと plugin の内側が要る6件**                                                     |
| [dock-tabs.md](dock-tabs.md)                       | ✅        | ドックと表示モードの列は踏んでいる。**ドックの外の列は1つも踏んでいない**（表末尾の「埋まっていないセル」）                                     |
| [book-view.md](book-view.md)                       | ✅        | 定跡ビュー。**古い引きを捨てる（※A）が軸。** 実プロセスで返る順を踏んだテストは無い                                                     |
| `study-positions.md`                               | ❌ 未作成 |                                                                                                                                         |

**未作成を消さないこと。** 消すと「表を作った」だけで安心してしまう。

## 引用について（一覧はこの置き場のぶんだけ）

**他実装のコードや綴りを引くときは、引用元ごとに著作権者・ライセンス・LICENSE への
リンクを下の一覧へ足す。** 規律の出所は `research/README.md`（引用元のライセンスと
著作権者を各ディレクトリの README に書く）。**下の一覧が持つのはこの置き場で引いたものだけ。**
他の場所で引くときは、そのディレクトリで同じことをすること —— 義務は `docs/` 全体に掛かる。

- `yaneurao/YaneuraOu`（**GPL-3.0**、
  <https://github.com/yaneurao/YaneuraOu/blob/master/LICENSE>）。
  LICENSE は GPL-3.0 の本文だけで、個別の著作権表示を持たない
- `yaneurao/YaneuraOu-ScriptCollection`（Copyright (c) 2025 yaneurao、MIT License、
  <https://github.com/yaneurao/YaneuraOu-ScriptCollection/blob/main/LICENSE>）
- `sunfish-shogi/shogihome`（Copyright (c) 2022 Kubo Ryosuke、MIT License、
  <https://github.com/sunfish-shogi/shogihome/blob/main/LICENSE>）

引くのは実装を論じるのに要る範囲だけで、**成果物をこのリポジトリの配布物に含めない。**

## 他リポジトリのパスの書き方

**掛かる範囲は `src/__tests__/docsSourcePaths.ts` が1箇所で決める**（この置き場と画面の仕様）。
**この置き場の外にも掛かる。** `IDEAS.md` / `PREMISES.md` / `decisions/` / `proposals/` は
ShogiHome のパスをバッククォートのまま書いているが、そちらは範囲外なので落ちない。
**範囲に入っている置き場でこの書き方を破ると赤くなる**——直し方はこの節が持つ。

**広げるときの手順はこの節が持たない。** 落ちるものには外部リンクで片付かない種類が
あり、その一覧と順序は `src/__tests__/docsSourcePaths.test.ts` の doc にある。

`src/__tests__/docsSourcePaths.test.ts` が、走査範囲の doc の中でバッククォートに囲まれた
パスの実在を要求する。**要求されるのは自リポジトリの起点と綴りが重なるものだけ** ——
`src/` / `src-tauri/` / `docs/` で始まるか、`src/` の直下のレイヤ名
（`entities/` など）で始まるもの。判定を持つのは `src/__tests__/docsSourcePaths.ts`。

**ShogiHome は `src/` から始まるので、ここに当たる。囲まずに外部リンクで書く。**
囲むと「実在しないパスを指している」で落ちる。

```markdown
[ShogiHome src/background/book/yaneuraou.ts][shogihome-yaneuraou]

[shogihome-yaneuraou]: https://github.com/sunfish-shogi/shogihome/blob/v1.29.0/src/...
```

**参照名は `<リポジトリ名>-<対象>`。** 略すと、同じ表が複数の他リポジトリを引いたときに
参照名から出典が読めなくなる（上のとおり、引く相手は複数ある）。
定義は使うファイルの末尾に置く。使用と定義の対応は
`src/__tests__/stateTransitionIndex.test.ts` が見る。

**やねうら王は `source/` から始まるので、この検査には当たらない。囲んでよい。**
当たらないのは綴りが重なっていないからであって、腐らないからではない。

**リンク先はタグで固定する。** 一次資料として引いた行が、あちらの `main` の移動で
別のものを指すようになる。

**行番号を引いたら、囲む・囲まないに関わらず版を残す。** 腐りやすいのは
ファイルの参照より行番号のほうで、しかも版が無いと**どの時点で数えた行なのかを
遡れない**ので、ずれていることにも気づけない。リンクにしないなら、表の冒頭に
「行番号は `<tag>` 時点」と書く。

## 表を書くときに毎回忘れるもの

このリポジトリで忘れたもの:

- **否定方向の遷移**（ready になる、だけでなく ready でなくなる）
- **同じ値のままの再初期化**（識別子が変わらないエンジンの再起動）
- **利用者による中断**（停止ボタン、モーダルを閉じる、棋譜を閉じる）
- **失敗**（成功だけ書いて失敗を書かない、が最頻）
- **外部プロセスの状態を列に入れる**。入れ忘れが issue #120 の BLOCK だった
