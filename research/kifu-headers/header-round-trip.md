# 棋譜のヘッダが保存と読み込みの往復で残るかの事実（取得日 2026-12-07）

obs-shogi は、棋譜を tsshogi で読み（`src/entities/kifu/api/parse.ts`）、変換クレートで書く（`src-tauri/src/kifu/convert.rs`、`src-tauri/src/workspace/record.rs`）。
読む側と書く側が別の実装なので、ヘッダの欄が往復で残るかを、欄ごとに書いて読み戻して確かめた。方針と推奨は書かない。

等級の意味は `research/README.md` のとおり。「実測」と書いたものは、下の手順で書いて読み戻した結果。

## 版と出典

obs-shogi の `origin/main` 612da8d2 が固定している版を、手元のソースで読んだ。

- 変換クレート: `shogi-kifu-converter` 0.6.1（`Rioh1118/shogi-kifu-converter-obsshogi` のタグ v0.6.1、コミット 8f08d0aa97f187bc8b012981a9686cd5862eed9c。`src-tauri/Cargo.lock`）、MIT
- tsshogi 2.3.4（`package.json` の `^2.3.4`、`node_modules/tsshogi/package.json`）、MIT

出典の書き方: 「パス L行番号」。変換クレートのパスはクレートの根から、tsshogi のパスは `node_modules/tsshogi/` から。

## 手順

1. 欄を入れた JKF を、変換クレートの `try_to_kif_owned` / `try_to_ki2_owned` / `try_to_csa_owned` と `serde_json::to_string_pretty` で4形式に書く
2. 書いた本文を、アプリの読み込みと同じ tsshogi の `importKIF` / `importKI2` / `importCSA` / `importJKFString` で読み、`exportJKF` の `header` を見る
3. CSA は、2で読んだヘッダをもう一度1で書き、2度目の保存で何が残るかも見る

アプリの CSA の書き出し（`spell_csa_for_viewer`）はコメントの行だけを直し、ヘッダはクレートのまま書く（`src-tauri/src/workspace/record.rs` L100-116）。
だから CSA のヘッダは、クレートの `try_to_csa_owned` で書いた結果と同じになる。
コメントを見た手順だけは、アプリと同じく各行の頭に `*` を足してから書いた。

手順のコードはリポジトリに入れていない（リポジトリの外の Cargo のプロジェクトと node のスクリプト）。

## 事実

### H1 KIF と KI2 は、ヘッダの全部の欄を `欄：値` の1行で書く

- H1-1 [確定] 欄の名前は JKF のキーをそのまま書く。標準でない欄（`tags`・`note`）も書く（`src/converter/kakinoki.rs` L166-182）
- H1-2 [確定] 値の改行は空白1つに置き換え、空の行は落とす（`src/converter.rs` L37-43 の `on_one_line`）。実測: `note` の `一行目\n二行目` は、読み戻すと `一行目 二行目`
- H1-3 [確定] 欄の順は保存のたびに変わりうる。JKF の `header` を `HashMap` で持ち（`src/jkf.rs` L337）、その順で書く（`kakinoki.rs` L170）。
  実測: 13欄を入れた JKF を書くと、`持ち時間` `先手` `note` `tags` `場所` … の順で出た
- H1-4 [確定] 値が空の欄も `先手：` と書く。tsshogi は値が空の欄を読み捨てる（実測）
- H1-5 [確定] 実測: `先手` `後手` `先手省略名` `後手省略名` `開始日時` `終了日時` `棋戦` `表題` `戦型` `持ち時間` `場所` `tags` `note` は、KIF でも KI2 でも、同じ名前と値で読み戻せた。
  日付が `2024年8月31日` の形でも、持ち時間が `各6時間` の形でも残った
- H1-6 [確定] 実測: 駒落ちの `下手` `上手` も同じ名前で読み戻せた

### H2 CSA は、7つの欄だけを書き、ほかを書かない

- H2-1 [確定] 書くのは `先手`（無ければ `下手`）→ `N+`、`後手`（無ければ `上手`）→ `N-`、`棋戦` → `$EVENT`、`場所` → `$SITE`、`戦型` → `$OPENING`、
  `開始日時` → `$START_TIME`、`終了日時` → `$END_TIME`、`持ち時間` → `$TIME_LIMIT`（`src/converter/csa.rs` L109-138）
- H2-2 [確定] `開始日時` と `終了日時` は `YYYY/MM/DD` か `YYYY/MM/DD HH:MM:SS` の形のときだけ書く（同 L140-150）。実測: `2024年8月31日` は書かれなかった
- H2-3 [確定] `持ち時間` は `HH:MM+SS` の形のときだけ書く（同 L152-162）。実測: `各6時間` は書かれず、`06:00+60` は書かれた
- H2-4 [確定] ほかの欄は書かない。クレートの doc がそう書き、obs-shogi の新規作成が書く `tags` と `note` を名指しする（同 L15-19）。
  実測: `先手省略名` `後手省略名` `表題` `tags` `note` は CSA に出なかった
- H2-5 [確定] CSA から読んだ欄でも、変換クレートが書かない欄は1回目の保存で消える。tsshogi は `$TIME+` `$TIME-` `$MAX_MOVES` `$JISHOGI` `$NOTE` を
  `先手持ち時間` `後手持ち時間` `最大手数` `持将棋` `備考` の欄として読む（`dist/esm/csa.mjs` L119-132 の `csaNameToRecordMetadataKey`）。
  実測（2026-12-07）: この5行を持つ CSA を tsshogi で読み、その `header` をアプリの CSA の書き出し（`spell_csa_for_viewer`）で書くと、5行とも無かった

### H3 CSA の `$EVENT` を、tsshogi は表題として読み、変換クレートは棋戦として読む

- H3-1 [確定] tsshogi は `$EVENT` を `RecordMetadataKey.TITLE` に写す（`dist/esm/csa.mjs` L120）。`exportJKF` はこれを `表題` の欄にする（実測）
- H3-2 [確定] 変換クレートのパーサは `EVENT` を `棋戦` に写す（`src/parser/csa.rs` L301）。書く側も `棋戦` を `$EVENT` に書く（H2-1）
- H3-3 [確定] obs-shogi の棋譜検索がヘッダを読む口も、`$EVENT` を `棋戦` に写す（`src-tauri/src/workspace/headers.rs` の `csa_fields`）
- H3-4 [確定] 実測: `棋戦` を入れた JKF を CSA で書き、tsshogi で読むと `表題` になった。その JKF をもう一度 CSA で書くと、`$EVENT` の行が無くなった（`表題` は H2-4 で書かれない）
- H3-5 [確定] tsshogi が CSA を書くときは、`$EVENT` に棋戦・表題・作品名・発表誌の最初にあるものを書く（`dist/esm/csa.mjs` L417-423）。obs-shogi はこの経路を使わない

### H4 CSA を読み戻すと、駒落ちの対局者は先手・後手の欄になる

- H4-1 [確定] 実測: `下手` `上手` を入れた香落ちの JKF を CSA で書いて tsshogi で読むと、`先手` `後手` の欄に同じ値が入った。値は残り、欄の名前が変わる
- H4-2 [確定] 実測: 同じ JKF に `手合割：香落ち` の欄も入れて KIF と KI2 で書き、tsshogi で読むと、`header` に `手合割` は無かった（`下手` `上手` だけ）。手合割は `initial.preset` に入る。
  JKF で書いて読むと `手合割` は `header` に残った

### H5 JKF は全部の欄を残す

- H5-1 [確定] 実測: JKF で書いて `importJKFString` で読むと、H1-5 の全部の欄と、値の改行（`一行目\n二行目`）が残った。欄の順は H1-3 と同じく変わりうる

### H6 開始局面のコメントは、4形式とも改行ごと残る

- H6-1 [確定] 実測: 指し手が0手で、開始局面（JKF の `moves[0]`）のコメントが `一行目` `二行目` の2行の棋譜は、KIF・KI2・JKF で2行のまま読み戻せた。
  KIF と KI2 では、指し手の見出しの後に `*一行目` `*二行目` の行として書かれる
- H6-2 [確定] 実測: CSA は、各行の頭に `*` を足して書くと（アプリの `spell_csa_for_viewer` と同じ）`'*一行目` `'*二行目` の行になり、2行のまま読み戻せた。
  `*` を足さずにクレートだけで書くと、tsshogi はそのコメントを読まない（`record.rs` の `spell_csa_for_viewer` の doc が書く理由）
- H6-3 [確定] 0手の棋譜を開くとき、コメントの行（KIF の `*`、CSA の `'`）は「0手の棋譜に書かれうる行」に入る（`src/entities/kifu/lib/movelessKifu.ts`）

### H7 tsshogi が名前を知っている KIF の欄

- H7-1 [確定] tsshogi が標準の欄として名前を持つのは、`先手` `後手` `下手` `上手` `開始日時` `終了日時` `対局日` `棋戦` `戦型` `表題` `持ち時間` `秒読み` `消費時間` `場所` `掲載` `備考`
  `先手省略名` `後手省略名` `記録係` と、詰将棋の欄（`作品番号` など）、CSA 由来の `先手持ち時間` `後手持ち時間` `最大手数` `持将棋`（`dist/esm/kakinoki.mjs` L18-53）
- H7-2 [確定] メモに当たる標準の欄は `備考`（`RecordMetadataKey.NOTE`、同 L34）。`note` と `tags` は tsshogi の名簿に無く、独自の欄として読み戻される（実測で残った。H1-5）

## 失効条件

- 変換クレートか tsshogi の版が上がったら、H1〜H6 を同じ手順で測り直す
