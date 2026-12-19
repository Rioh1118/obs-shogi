# IDEAS

「やるかもしれないが、6週間以内に着手しない」もの置き場。

**運用ルール**: issue を新規に立ててよいのは **6週間以内に着手するものだけ**。それ以外はここに1行で書く。
ここから issue に昇格するのは、6週間以内に着手すると決めたときだけ。

> 背景: backlog は持ち越すだけでコストになる。本当に重要なアイデアは何度でも戻ってくる。
> 以下は 2026-07-27 に `direction:maybe` ラベルごと整理したもの。**すべて issue として再オープン可能**（番号を残してある）。

---

## 解析キャッシュ永続化（旧 Phase 1 / #86–#89）

局面に解析結果を紐付けて保存する構想。4 issue に分解済みだった。

- #86 Rust `analysis_cache` モジュール（load/save + atomic write）
- #87 FE `entities/analysis-cache` + Provider 統合 + 自動書込
- #88 `KifuMoveCard` 解析済バッジ + AnalysisPane 履歴セクション
- #89 解析キャッシュの肥大化対策 policy

判断: 方針転換メモで「あると良い」＝必須ではない。解析は現状 transient で設計されており（Analysis aggregate は永続しない）、永続化は aggregate 境界の変更を伴う。T1 が片付くまで着手しない。

## 定跡まわりの周辺タスク（旧 Phase 4 / #102–#104）

- #102 解析キャッシュ import / export（JSON + CSV）← 上記が前提
- #103 AI Library UI を新 book formats に対応
- #104 `.sbk` 直接対応の調査タスク

判断: 定跡の read/write 本体（#84 #90–#101）が先。

なお ShogiHome は4形式の read/write/変換をテスト付きで実装済みだが、**それは捨てる理由にならない**。
判断の軸は「将棋AI開発者の需要を取れるか」（→ `PREMISES.md` P-008）。
`.sbk` の仕様把握には ShogiHome の `src/background/book/sbk.ts` が参考になる。
**`.db.bin` は実在しないフォーマットなので #103 / #104 で拡張子を数えるときは注意すること**
（やねうら王のバイナリ定跡は `.ybb`）。

## 棋譜内しおり（#118）

「この棋譜の山場」を手にマークする機能。課題局面（study positions）とは別物。
判断: 注釈機能（marks / file-meta）の設計が未決着なので、それを決めるまで着手しない。
（「2系統に分裂」は誤りと判明している。2本目の系統は origin にもローカルにも見つからなかった。2026-07-27 に確認）

## #120 の積み残し（構造）

レビュー3ラウンドで「別 issue に送る」と判定した所見のうち、**失敗経路以外**のもの。
失敗経路に関わる分は #157 / #158 として issue にした。以下は構造的な負債で、
単独で着手する価値がまだ判断できていない。

- **局面の同一性キーが3系統3粒度ある** — Rust の `position_key_from_sfen` にまで及ぶ。
  横断検索は `PositionKey`(SFEN由来)、棋譜内は `tesuuPointer`、解析はまた別。**触るなら一度に揃える**
- **`tesuuPointer` の生成が3箇所に重複** — `CLAUDE.md` は「`indexOf(",")` によるパースの重複」と
  書いているが**該当0件**。実在するのは生成側の重複。記述を直すこと
- **`entities/` の公開境界が10スライス中2つ欠落** — 揃えるには3段階の順序が要る
- **`ModalType` union が上位層のスライスの一覧を持っている** — 下位層が上位層の一覧を知っている
- **Rust `open_project` にコマンド層・ドメイン・IO が同居**（144行）

**状態遷移表を他のモジュールに広げるかは未決。** いまは非同期・並行・外部プロセスが絡む箇所に
限って使う道具であって、規約ではない。

---

## 未 issue のアイデア

- **「箱」を、指している物の名前に言い換える** — 2026-12-15 時点で文書38行・コメント61行（`devVocabulary` と `commentReadability` の `箱` の上限。将棋の「駒箱」は数えない）。CSS のボックスを指す行はボックス、失敗を伝える画面の要素を指す行（「失敗の箱」）は部品の名前か「表示」にする。デザインシステムのトークンの説明（`semantic.tokens.json` の `lm-z-error-fallback`）も含む。範囲ごとに片付けて上限を下げる
- **合流 / transposition を DAG として扱う** — KIF/KI2/CSA はいずれも仕様として合流を持たず、木構造では千日手や局面の合流を表せない（ShogiHome の issue #236 も同じ点を挙げている）。横断検索側は `PositionKey`(SFEN由来) なので既に合流に強く、棋譜内表現だけが木。着手前に現行 `normalizedTree` の設計影響を調べること
- **「ShogiHome で開く」導線** — エンジン/対局/検討 GUI を自前で磨くより価値が高い可能性
- **棋譜ブログ向けの出力** — ShogiHome #1271（複数棋譜横断の一括局面図）が 2025-07 から open のまま
- **`AsyncResult` の検査が、深いプロパティ経路の呼び出しを見ていない** —
  `src/__tests__/asyncResultUse.test.ts` の `bareCallOf` が拾えるのは `await f(` と
  `await obj.f(` の2形だけ。`await a.b.c(` と `await a!.b(` は素通りする。
  いま素通りしている 15 行は全て test か `AsyncResult` を返さない呼び出し
  （`navigator.clipboard.writeText`）なので**本番のコードで漏れているものは無い**が、
  緑を「戻り値を捨てている箇所は無い」と読める状態ではない。
  **正規表現を1箇所広げるだけでは済まない**——広げた瞬間に 15 行が赤くなり、
  1件ずつ「読むべきか、免除の注記を付けるべきか」を決めることになる。まとめて着手するときに
  1度で決めること
- **深さを指定した解析が、定跡の行の深さで止まる** — `src-tauri/src/engine/analysis/analyzer.rs` の `reached_depth` は
  候補手の `depth` を見るので、定跡にある局面では `depth 40` の定跡の行（`from_book`）が来た時点で、読まずに
  指定の深さへ届いたことになる（コードを読んだ所見。画面から呼ばれるかは確認していない）
- **`storage/mod.rs` が `pub use` で再輸出し、本体の関数も置いている** — `docs/rules/rust.md` の R-RSL-2 の例外。`the_engine_root_only_declares_modules` は `engine/` しか見ない（2026-12-12、ADR を整理したときに見つけた）
- **Tauri コマンドが `commands` レイヤの外に1つある** — `src-tauri/src/app_menu.rs` の `#[tauri::command]`（`docs/rules/rust.md` の R-RSL-1）。置き場を移すか、規則に例外を書くかを決める。`commands` の外のコマンドを止める検査も無い（2026-12-12、ADR を整理したときに見つけた）
- **symlink とリンク先で棋譜の拡張子が違うと、保存はリンクの名前の形式の中身をリンク先へ書く**（`link.kif → a.csa` なら、KIF の中身を `a.csa` へ書く）。開くときもリンクの名前の形式で読むので、画面から作るのは難しい（2026-12-13、symlink の棋譜の保存を直したときに見つけた。未再現）
- **索引が監視から変更を受け取れないとき（`feed_index` が偽）、ログにしか出ない** — `src-tauri/src/search/project_manager.rs` の `start_ingest`。画面の監視の語は「拾えている」のまま残る（2026-12-13、監視が拾えていないことを画面に出す変更のレビューで見つけた）
- **`reducer.test.ts`（`entities/analysis`）の doc が、見ていない検査を名指ししている** — 「書き手の場所は
  `stateFieldWriters` が見る」と書くが、`stateFieldWriters.test.ts` が読むのは `entities/game` の reducer だけ

## SCSS の既存の負債（`refactor/app-shell-wiring` のレビューで出たもの）

2026-09-06 の app-shell-wiring のレビュー（r1）の ui reviewer が挙げたもの。
**その PR は SCSS を1行も触っていない**ので範囲外にした。どれも単独では
着手する価値を判断できていない。

- **`--kifu-w` が2ファイルで別の意味で定義されている** — `.kifu` が自分の上で
  `29rem` を再定義するので `.workspace` の `clamp(...)` は内側では見えない。
  1280px 幅で約4rem ずれる。`.kifu` を別の場所に置いた瞬間に 29rem 固定へ戻る
- **`AppLayout.scss` が widget のルートクラスを名指しで上書きしている** — 打ち消しに
  見える `border` / `box-shadow` / `background` は元の宣言が無く、何も打ち消していない。
  寸法の契約が page と widget の2ファイルに割れている
- **解析ペインの `--active` が効かない** — `.analysis-header__icon` が svg に直接
  `color` を宣言していて親の `color` が継承に負ける。オン状態の表現も
  「クラス」「`aria-pressed` だけ」「アイコン差し替え」の3通りに割れている。
  向きのトグルは `?pov=gote` が付いていても見た目が素の状態と同じ
- **閉じたサイドバーの `transition` が一度も走らない** — 実際に変わるのは親の
  `grid-template-columns` と登録されていないカスタムプロパティで、どちらも遷移しない。
  仕切り線もスロットと `.sidebar` の2箇所で別々の直値で引かれている
- **メディアクエリの breakpoint が13種類の直値で散っている** — 対象幅（1280px 以上）では
  1つも発火しない。共有の定義が `src/index.scss` に無く、`scssScale` の検査も
  `@media` の条件部を対象外にしている
- **解析ペインの帯の右余白だけがコンテナの幅に比例する** — `padding-right: clamp(4rem, 18%, 20%)`
  で、ペインを広げるほど道具の並びが中央側へ寄る。左は `4rem` 固定で非対称。
  **なぜ右だけ空けるのかが現物からも履歴からも復元できない**（`419bd5df` で `20%` として
  登場し、`cc8ec2d4` で軟らかくなったが、どちらのメッセージにも理由が無い）。
  避けている相手があるのか、見た目の判断なのか、名残なのかが読めないので**動かせない**。
  #113 の C18 が「この余白の『なぜ』を書く」を予定していたが、
  **推測で「なぜ」を書くのは腐ったコメントを1つ足すのと同じ**なので書かずに残した

## `.tsx` のインライン直値が、どの検査にも数えられない（#436 のレビューで出たもの）

2026-09-08 の 436-error-boundary-layers のレビュー（r1）の r1-21（ui reviewer）。
**その PR では直値そのものを消した**ので、走査は要らないまま残した。

- `scssScaleCounts` も `scssContrast` も `scssFiles(SRC)`（`.scss` だけ）を歩く。
  `tsFiles` を歩いて `style={{` の中の長さ・色リテラルを数えれば、「ここだけは直値でよい」という
  例外が意図した数に留まっていることを機械で保てる。**いまは例外が無言で増やせる。**
  実測は消した ADR-0003 の「諦めるもの」にあった（`git show 50f4e677:docs/decisions/0003-scss-scale-tokens.md`）

## 到達しない分岐が `Board` に残っている

2026-09-06 の app-shell-wiring のレビュー（r2）の r2-10 の付随（ui reviewer）。
**SCSS の話ではない**ので上の節とは分けてある。

- **`Board` の「盤面を読み込み中...」は到達しない** — `AppLayout` の `hasKifu` が同じ `view` を
  見て分岐しているので、`Board` が描かれた時点で `view.pieces` は必ずある。しかも
  `.board-loading` の CSS 規則はリポジトリに1つも無く、ビルド後の CSS にも出ない。
  **仕様の側は直してある**（`docs/spec/screens/board.md` の P0 の※）。残っているのは
  分岐そのものを消すかどうかで、消すなら `GameView` の `hasKifu` と `pieces` を
  1つにするかと一緒に決めることになる

## 呼び出し元の無い公開 API が、スライスの barrel と context に残っている

2026-09-06 の app-shell-wiring のレビュー（r3）の r3-17（architecture reviewer）。
`entities/file-tree/index.ts` は「ここに並ぶのはスライスの外に呼び出し元があるものだけ」を
規約として書いているが、機械が見ていないので守られているのは一部だけ。

- **barrel と context に、呼び出し側のいない口が残る。** `entities/search/index.ts` は
  型を中心に約30名を公開していて、スライス外の消費は7名。
  `sliceBarrels.test.ts` は「barrel が在ること」しか見ておらず、
  **未使用の export を数える走査は無い**。足せば落ちる
- **閉じるなら走査ごと入れる。** `src/__tests__/sliceBarrels.test.ts` の `publicModules()` に
  「公開する名前ごとにスライス外の出現があること」を足せば barrel 側は落ちる。
  `model/types.ts` の context インターフェースまで広げれば context 側も同じ形で落ちる

- 局面検索の「1つの検索」という単位が `entities/search` に無い。rid・撃ち直しの重複除け・取り下げ・破棄は `features/position-search/model/useSearchSession.ts` にまとまったので、`entities/search` に2つ目の呼び出し側が出たらそのまま下げられる

## 公開リポジトリとしての体裁が、配布物とドキュメントで揃っていない

2026-09-07 の 441-unmount-session のレビュー（r6）の所見（oss-hygiene）。
#441 の範囲外として持ち越した。**どれも `main` から在る。**

**判断: 6週間以内に着手しない。** 利用者に見える不具合ではなく、
公開の体裁（画像・前提・帰属）は T1 の機能が落ち着いてからまとめて直す方が安い。
帰属表示だけは配布を増やす前に要る——**Releases を人に配り始める回**が着手の合図。

- **README のトップ画像が古い。** 解析ペインのヘッダはボタン5つで、🔖（課題局面）が写っていない。
  仕様（`docs/spec/screens/analysis-pane.md`）と実装は6つ。README の Features にも
  課題局面が無いので、画像・機能一覧・仕様が揃って1機能を落としている
  （CONTRIBUTING は両方必須と書いている）
- **手元でビルドする前提が足りない。** Tauri の Linux 依存（`libwebkit2gtk-4.1-dev` ほか）は
  `.github/workflows/ci.yml` にしか無い。README と CONTRIBUTING の「前提」は
  同じ3行が二重にあり、片方だけ直すとまた食い違う
- **第三者コードの帰属表示が配布物に無い。** `src-tauri/Cargo.toml` は
  `license = ""` / `authors = ["you"]` / `description = "A Tauri App"` の雛形のままで、
  `package.json` にも `license` が無い。MIT / BSD 系はバイナリ配布でも著作権表示を求める。
  **`public/` に、どこからも参照されていない画像2枚が同梱されている**（`駒箱.jpg` /
  `kaya.jpg`）。`knip.json` の走査は `src/**` だけなので機械でも見つからない

**フォントは別**（→ #503）。`index.html` が読む Google Fonts は、アプリ自身の CSP に
オリジンが無いので**配布物では1本も読めない**。dev サーバには CSP が乗らないため
開発中と字面が違う。体裁ではなく不具合なので issue にしてある。

### 着手の合図は、もう過ぎている

2026-09-07 の 441-unmount-session のレビュー（r29、oss-hygiene）。
上は「**Releases を人に配り始める回**が着手の合図」と書いているが、実測では
v0.1.0（2026-02-27）から v0.2.1（2026-03-21）まで**9本が既に公開済み**で、
README がそこへ利用者を誘導している。**帰属表示の判断は据え置けない。**

同じラウンドで挙がった、上に無いもの。

- **`CODE_OF_CONDUCT.md` に報告の連絡先が無い。** 「リポジトリ所有者に連絡」としか
  書いておらず、GitHub に非公開 DM は無い。公開 issue を立てさせるのは同じ文書の
  「報告者の身元は秘匿されます」と矛盾する。`SECURITY.md` の窓口を流用できる
- **`docs/` に索引が無い。** 直下に運用の記録（`IDEAS` / `PREMISES` /
  `OPEN-QUESTIONS` / `OPERATING-MODEL`）と利用者向け（`spec/`）が並び、
  アルファベット順で最初に来るのが「やらないこと置き場」
- **Rust の版が3箇所で違うことを言っている。** README と CONTRIBUTING は `stable`、
  `rust-toolchain.toml` は固定、`Cargo.toml` の `rust-version` は雛形の既定値
- **画面仕様2本が、`.gitignore` された `.claude/plans/` を設計の出典に挙げている。**
  外部の人は辿れない

**ここに並べたものは issue にしない**（`docs/OPERATING-MODEL.md`）。着手すると決めた
時点で昇格すること。

## `entities/ai-library` の `api/` を barrel に載せるか

2026-09-07 の 441-unmount-session のレビュー（r12）の所見17（architecture）で、`entities/engine` の
`api/` が barrel を通さずに読まれていると出た。エンジン横断の棚卸し（`docs/audits/2026-11-engine.md`）で、
読まれていたもののうち `aiLibrary` は `entities/ai-library` へ、`setPositionFromSfen` は `entities/analysis` へ移し、
`probeEngine` は `entities/engine` の barrel から出した。`entities/engine` へ深く入る import はもう無い。

残るのは `entities/ai-library` で、barrel を持たず `features/settings` が深く読む。`sliceBarrels` は
barrel を持つスライスしか縛らないので、いまは何も検査されていない。

**判断: 6週間以内に着手しない。** 利用者に見える不具合ではない。

- **(a) `api/` を境界として認めて barrel に載せる。** 載せたモジュールの deep import が
  その瞬間に `sliceBarrels` の違反になる（`vi.mock` を含むファイルは免除）
- **(b) `api/` を非公開のままにする。** スライスを跨ぐ語彙は
  跨がせず、呼び出し側側が自分で持つ。IPC の境界の型が緩む

## エンジン横断の棚卸しで送った、振る舞いの変わる直し

`docs/audits/2026-11-engine.md`（基点 20b74095）で見つけ、振る舞いか画面の文言か線の文言が変わるので、
構造の整理の PR に混ぜなかったもの。根拠と場所は ID でそちらを引く。**判断: 6週間以内に着手しない。**
第3範囲（オプションの部品）を始めるなら、R-15 だけは先に取る。

- **B-9** 対局の失敗の文（`GameResult.detail`、`start_game` の `Err`）に USI の語が乗って線を越える。故障の種類を型にする
- **B-14** 検討の停止の `by` を Rust が任意の文字列で受ける。serde の列挙にし、知らない値を断る
- **R-15** TS が USI の名前（`MultiPV` の写し、`Threads`、`USI_Hash`）を綴る。カードの見出しを Rust の辞書に揃える
- **R-12 / R-13 / R-14** 「中止」の判定、中止の文、ボタンの語が `entities/engine` と `entities/analysis` と widget に割れる
- **R-16 / R-17** 候補手の数の欄が `fitSpin` を通らない。帯の「設定を開く」が `useOpenSettings` を通らない
- **D-4 / D-5** 評価関数の優先の規則と、保存するプリセットの正しい形が2か所にある
- **W-7 / W-8 / W-9** 同じ種類を2語で言う文言、画面に出る英語の `New Preset` と `(copy)`、カードの英語の見出し
- **C-2 / C-5 / C-6** `EngineAction` の部品と型の同名、`startInfiniteAnalysis` の同名、`engineKey` の2つの値
- **P-5** `isPresetConfigured` と `bookInUse` が `entities/engine-presets` の型のファイル（`model/types.ts`）にある

## 貼った棋譜を打鍵のたびに読み直している

`fix/create-file-import-face` のレビュー（perf reviewer）。`useKifuImportDraft` は
`rawContent` が変わるたびに `readKifuText` を同期で呼ぶ。実測（Node v26、この repo の
tsshogi 2.3.x）で **KIF 1KB あたり約 0.47ms**、総手数に線形。

| 入力                     | 大きさ | 1回のパース |
| ------------------------ | ------ | ----------- |
| 300手・分岐なし          | 9.6KB  | 5.7ms       |
| 300手 ＋ 変化50本×10手   | 26KB   | 13.2ms      |
| 300手 ＋ 変化200本×10手  | 72KB   | 35.3ms      |
| 300手 ＋ 変化1500本×10手 | 479KB  | 226ms       |

**問題になるのは手数ではなく変化の本数。** 総手数800手（約32KB）を跨ぐと打鍵ごとに
1フレーム落ちる。貼るのは1イベントなので体感に出るのは**貼ったあとに打ち足したとき**で、
研究用の分岐付き棋譜は容易にこの域に入る。

直すなら2段階。(1) 直前に読んだテキストを覚えて、`trim()` が同じなら読み直さない
（末尾に改行を足しただけでも全文を読み直している。仕様への影響ゼロ）。
(2) trailing debounce を 100〜150ms。貼り付けは1イベントなので体感は変わらない。
**仕様書の「貼った瞬間に読む」とは矛盾しない**（150ms 後に出る）。

固定するなら `vi.mock` で `readKifuText` の呼び出し回数を数え、fake timer で
連続した `change` が1回にまとめられることを見る。

## feature の SCSS が shared の部品の内部クラスを掴んでいる

同じレビュー（ui / architecture reviewer）。`KifuImportForm.scss` は
`.form` / `.form__group--buttons` / `.form__textarea` を子孫セレクタで掴み、
`PositionEditor.scss` も同じことをしている。**依存はどこにも宣言されない** ——
`shared/ui/Form` の DOM 構造が変わると、この2つのフォームのレイアウトだけが静かに崩れ、
lint もテストも、ソースを走査するテストも赤くならない。

件数の上限（`src/shared/ui/**` の外の SCSS が `.form` / `.notice` / `.fsError` /
`.modal` で始まるセレクタを書く数）なら今日から張れる。0 にはできないので
`check-deadcode.sh` と同じ「増える方向にだけ落とす」形。

## 自動再開に、差の出る筋を組めていない門が2つある

2026-09-07 の 441-unmount-session のレビュー（r29、react reviewer）。
`provider.tsx` の追従 effect にある `bookIfRestarting()` と、`runRestart` の
`sentSfenRef` の門。**3ラウンド続けて、落としても全テストが緑になる筋しか作れていない。**
落とすのは危ない（差が無いことを示せていないだけで、無いことの証明ではない）が、
「効いている」と読める根拠も無い。**#489 で自動再開の8本の ref を切り出す回に、
機構ごと見直す対象として拾うこと。**

## 辿った局面を、綴りを経由せずに定跡の鍵にする

#95（定跡ビュー）のレビュー（perf reviewer）。実測は release / aarch64 macOS、
実物の定跡 `user_book1.db`（11.3 MB / 111,176 局面）。

`walk_line` は1手ごとに `position.to_sfen_owned()` で綴りを作り、
`to_book_key` がそれを読み直して盤・持駒・駒数を検査し、同じ文字列を組み立て直す。
**1手あたりの時間の 65%、確保の 61%** がこの作り直しに乗っている
（16.5 回の確保のうち 10 回、2.15us のうち 1.37us）。

`to_sfen_owned()` の出力は既に正規形で、**実物 111,176 局面すべてで
手数トークンを落としただけの綴りが `to_book_key` の結果と1件もずれない**（ずれ 0 件）。
`sfen/key.rs` に3つ目の入口（`PartialPosition` → `BookKey`、確保1回）を足せば消える。

同じ回に、`BookReader` へ「先頭の1手の綴りだけ」を返す口を足すと、
`lookup` が候補手を丸ごと複製して2本目以降を捨てている分も消える
（1手あたり 候補手1本につき +0.066us。局面に 26 手あると他の全部と並ぶ）。

**実物の分布（平均 1.04 手 / 最大 5 手）では画面に出ない**ので送る。
効き始めるのは1局面に数十手を書く定跡で、そちらの上限と中断は #577。

## パスの末尾と親を取る実装を1つに寄せる

#95（定跡ビュー）のレビュー（architecture reviewer）。
`Math.max(lastIndexOf("/"), lastIndexOf("\\"))` の手書きが
`entities/book/lib/recents.ts` / `features/file-conflict/ui/ConflictMeta.tsx`
ほかに散っている。
`shared/lib/path.ts` は既に在る。

同じ知識（区切りは2種、末尾区切りの扱い、`at === 0` のときに何を返すか）が
層をまたいで散っていて、差も既にある（`bookParentPath` は `at <= 0` で `""`、
`ConflictMeta` の `dirname` は先に末尾区切りを落とす）。

走査は書ける（字面の出現数を現在値で上限にする検査）が、
**集約が先**。上限だけ置くと、寄せ先が無いまま赤くなる。

## 「ホバーの目印＝押せる」をデザインシステムに書く

#95（定跡ビュー）のレビュー（ui reviewer）。
ドックの隣り合うタブで、同じ濃さのホバーの塗りが片方は「押せる」、
片方は「押しても何も起きない」を意味していた（#95 では定跡側を下線に替えた）。

**対応そのものがどこにも綴りとして無い**ので、次に表を足す人は同じ判断を
その場でやり直す。デザインシステムの `design-system/design_system/patterns/` に、
背景の塗り・下線・`cursor` のどれが何を意味するかを書く。

あわせて、`:disabled` の薄さがリポジトリ全体で
0.25 / 0.35 / 0.4 / 0.45 / 0.5 / 0.52 / 0.55 / 0.6 / 0.66 の9通りに散っている。
1つ選んでトークンにすれば、`scssScaleCounts` と同じ形の件数の上限が置ける。

## `pickBookFile` を `entities/book` へ移す

#95（定跡ビュー）のレビュー（architecture reviewer）。
定跡の4拡張子（`db` / `bin` / `sbk` / `ybb`）が `shared/api/picker/` に手写しされていて、
受理集合を決めている実装（`src-tauri/src/book/types.rs` の `from_path`）とは別の場所を
出典として指している。形式を5つ目にすると、`from_path` を直すだけでは選べるファイルが
増えない。

`shared/` には汎用の口（`pickFile(title, filters)`）だけを残し、定跡の語彙は
`entities/book/api/` へ移す。隣の `pickDirectory.ts` は `title` を引数で受ける
完全に汎用の口で、この2つは同じ棚に並ぶものではない。

走査も書ける（`from_path` の `Some("...")` と `extensions: [...]` の突き合わせ。
どちらも固定の1ファイルなので誤検知が出ない）。

## 設定ファイルの書き込みまわり（D1 のレビューで出たもの。2026-09-27）

- **`atomic_write` の一時ファイル名が固定**（`<名前>.tmp`。`crates/fs/src/write.rs`）。同じファイルへ2つの
  書き手が同時に書くと、同じ一時ファイルを切り詰め合う。アプリのウィンドウは1枚なので同じプロセスの中では
  起きない。多重起動を防いでいるかは確認していない
- **読めない設定ファイルを退避する仕組みが2つ**（`app.json` は `back_up_broken` で `.broken[.n]`、
  判定は TS。プリセットは `presets.rs` の `unused_path` で `.unreadable-<時刻>.json`、判定は Rust）。
  3つ目の設定ファイルを足すときに、どちらに倣うかを決めて寄せる。`app.json` 側は 99 個で上書きする
- **プリセットの重複した `id` を読み込みで採番し直し、次の保存でそのまま書く**
  （`normalizeLoadedPresets`）。`last_preset_id` などの参照が外れる。手で編集したファイルでしか起きない

## 評価関数・定跡の流し先で、判定表に載せていない形（F のレビューで出たもの。2026-09-27）

判定表は `docs/state-transitions/option-binding.md`。

- **`EvalDir` / `Eval_Dir` のエンジンで、選んだファイルの名前が送られない**（E3 / E4 は親のフォルダだけを送る）。
  フォルダの中に評価関数が2つあると、エンジンは自分の決めた名前（やねうら王なら `nn.bin`）を読み、
  利用者が選んだ方は読まれない。`EvalFile` 相当の名前を併せて申告するエンジンがあるかを実機で確認してから決める
- **`DNN_Model` と `EvalDir` を両方申告するエンジン**（ふかうら王と見ている。実機の申告は取っていない）では、
  E1 が当たってファイルを `DNN_Model` に送り、`EvalDir` は送らない。それで読めるかは確認していない
- **欄の名前が意味と合っていない**: プリセットの `bookEnabled` は「定跡を使うか」（解析と定跡ビューの両方。`bookInUse`）、
  `evalFilePath` はフォルダも入る。版を上げる変更と一緒に改名する（G の画面の作り直しで版を上げるなら、そこで）

## プリセット編集の置き場と分け方（U2 のレビューで出たもの。2026-10-04）

2026-10-04 の preset-dialog-b のレビュー（architecture）。

- **`fileLabel` がエンジンのフォルダの配置（`<名前>/eval|book/<file>`）を知っている**のに `features/settings/lib` にある。
  配置を変えると、表示だけが黙ってファイル名に落ちる。`entities/engine` に下げ、分解は `shared/lib/path.ts` に寄せる（#216）
- **「やめる」は Rust の取得を止めない**（上限まで動く。`probeEngine` の doc）。開くたびに読み込むので、
  応答しないドライブでは開いて閉じるたびに1本ずつ残りうる

## `GameManager` と `EngineRegistry` の語を揃える（#364 から。2026-10-31）

`GameManager` と `EngineRegistry` はどちらも ID で引く一覧（registry）だが語が違う。`registry.rs` は検討側からも使うので差分が対局の外へ出る。語を揃える利得に対して差分が大きく、やらない判断もありうる。

## 優先定跡

やねうら王は `BookFile` の名前に `-000`・`-001` … を付けたファイルを、本体の定跡より先に引く
（`research/engines/yaneuraou-files.md`）。同じ `book/` に置くと、エンジンの指す手と定跡ビューが出す手が食い違い、
エンジンのフォルダの候補にも別の定跡として並ぶ。束ねて1つの定跡として見せるかを決める。

判断: 置いている配布物が手元に無い。`.ybb` をエンジンに読ませる作業（[features/book.md](spec/features/book.md) の R-B1〜R-B5）が先。

## 置き場を追う effect の依存配列の抑止（`/gl-kit:harness-setup` を当てたときのレビューで出たもの。2026-12-06）

`src/widgets/kifu-stream/ui/KifuForkMenu.tsx` と `useBesidePlacement.ts` の4つの `react-hooks/exhaustive-deps` の抑止。
置き場を測る関数を `useEffectEvent` で包めば抑止が要らなくなる。ただし、リサイズとスクロールで呼ぶ関数が
最新の値を読むようになり、張った時点の値を読む今の動きと変わる。今の動きで古い位置に出る場面があるかは未再現。

判断: 動作が変わるので、整理の PR に混ぜない。再現の手順を作ってから、直す PR を別に切る。

## WebView2 のブラウザのキーを、Tauri のウィンドウの設定で止める

依存の更新（Tauri 2.12 → 2.13）で見つけたもの。
Tauri 2.13 でウィンドウの設定 `browserAcceleratorKeys`（`WebviewBuilder::browser_accelerator_keys`）が入った
（https://github.com/tauri-apps/tauri/pull/16397）。`src-tauri/src/browser_keys.rs` が WebView2 を直接呼んでいるのと同じことを、
`tauri.conf.json` の1行でできる。移せば `unsafe` の呼び出しと、Windows だけの依存（`webview2-com`・`windows-core`）が消える。

移さなかったのは、Windows の実機で F5・Ctrl+R・Ctrl+F が止まるかを確認できなかったため（判断 K13 の AC-K24 も実機で未確認）。
移すときは、`tauri.conf.json` の `app.windows[0]` に足し、`browser_keys.rs` と2つの依存を外し、
仕様（`docs/spec/features/keybindings.md` の K13）を直して、Windows の実機で F5 を押しても再読み込みされないことを確認する。

## 読み筋の表記を oxshogi の `formatUSIPVMoves` 1回で作る（2026-12-16）

oxshogi 0.2.3 への更新で見つけたもの。`formatMoveSequence`（`src/shared/lib/shogi/moveText.ts`）は、`parseUSIPV` の後に
手ごとに `formatMove` と `doMove` を呼ぶ。0.2.3 の `formatUSIPVMoves` は同じ表記・手番・王手かを1回の呼び出しで返し、
oxshogi の測った値では 30 手の読み筋で 213 µs が 17 µs になる（oxshogi の `CHANGELOG.md` の 0.2.3）。
移すときは、王手かの欄を使わないなら捨て、読めない手の扱い（今は前までを返す）が `invalid` の欄と同じかを、テストで比べる。

判断: 検討の画面で読み筋の表記が遅いと測れたら着手する。今は測っていない。

## webview だけが落ちると、対局の手が記録先に書かれない（2026-12-10）

対局の記録先を書くのはフロントの記録の書き手（`features/game-record`）なので、webview だけが落ちて Rust の対局が
走り続けると、その間に決まった手は記録先に入らない。仕様が求める「アプリが落ちても、決まった手までは残る」は満たす。
Rust に書かせる案は、盤に出す棋譜をフロントでも組むことになり、組む所が2つになるので退けた
（#829 の判断ポイント）。webview が落ちる不具合が実際に出たら、Rust の対局を止めるか、
Rust から手を取り直す経路を考える。

## Issue から移したもの（2026-12-09 の整理）

優先度が低く、60日以上動いていなかった Issue を閉じて、ここへ1行ずつ移した。番号の Issue に経緯と実測が残っている。
着手するときは、その Issue を開き直す。

- #212 検討の provider のテストが実時間で待ち、verify を数秒延ばす。verify の遅さが作業の妨げになったら着手する
- #360 エンジンの競合を、順序を指定して踏むテストが書けない（世代の確認と `Ready` の書き込みの間の窓）。エンジンの子プロセスを差し替えられる形にするときに着手する
- #370 barrel に載せないスライス（`entities/engine` など）が境界の検査から外れる。game-session は方針を `index.ts` に書いた。残りは #216 の barrel の規則と一緒に決める
- #378 `AnalysisResult` を entities 同士が横に取りに行っている。対局の画面を戻すとき（Q-003）に、型を両スライスより下の層へ下げる
- #386 状態遷移表が名指す TS の定数を消しても verify が落ちない（`NOT_RUST` の表）。表の定数を改名する変更が出たら着手する
- #392 `docs/rules/rust.md` の R-RSL-3・R-RSL-4（`pub` は doc を持つ、可視性は最小）を機械で守る。crate を割り直すときに一緒に入れる
- #393 `engine/protocol.rs` と `search/read/kifu_reader.rs` を責務で割る（`docs/rules/common.md` の R-RES-2。行数では割らない）。そのファイルを大きく触るときに割る
- #400 索引の状態の enum が2つあり、変換が無い。値を足すとき片方だけ直すと画面の状態だけが古くなる。索引の状態を足すときに1つへ寄せる
- #402 索引の bench が、1回の計測の揺れ（±15%）より小さい変化を見分けられない。索引の速さを詰める作業を始めるときに、繰り返しの計測と本番と同じ入口からの構築を入れる
- #408 `search/` の doc で「節」「段」が複数の意味で使われている。`search/` の doc を直すときに語を揃える
- #409 `search/index` と `search/position` の doc と名前が中身と合っていない（`IndexedFile` と `FileBuild` の名前など7点）。`search/` を整理するときに1本の PR で直す
- #411 索引の復元の入口 `decode_all` が200行を超え、doc が無い。全件作り直しになる条件は `docs/state-transitions/search.md` にある。復元の形式を触るときに節ごとの関数へ分ける
- #417 `mod scanning;` と書くだけで、区切り文字の手書き検査を免除できる。走査のヘルパを触るときに直す
- #427 索引のキャッシュの旧置き場のファイルが消されない（旧版から更新した環境だけに残る）。キャッシュの置き場か版を次に変えるときに、旧ファイルの扱いを決める
- #451 `AppConfigProvider` の context の値と関数が毎レンダ新しくなり、消費者の `useCallback` / `useMemo` が効かない。実害が測れたら直す
- #454 `docs/archive/2026-05-phase-roadmap.md` が、消えた `obs-shogi-spec.md` を現行として指す。archive を触るときに1行直す
- #461 エンジンのフォルダの画面（`useAiLibrary`）が設定の `ai_root` を state に写していて、正本が2つある。この画面を次に触るときに直す
- #464 高負荷のときだけ verify が `entities/analysis` のタイマーの未処理エラーで落ちた（2026-09-07 に3回）。もう一度出たら着手する
- #470 `NodeBox.scss` の `TODO(#246)` が閉じた Issue を指す。ファイルツリーの行を触るときに直す
- #471 検討の自動再開が、render 中に ref へ書いた関数で動く。実害は観測していない。#489 で自動再開を provider の外へ出すときに一緒に直す
- #473 エンジンが局面に追いつくのを待つ処理が、検討の provider に2つある。#489 で自動再開を provider の外へ出すときに1つにする
- #474 `failure-surfacing.md` の出典を、ブランチ名から PR 番号へ替える。台帳を書き換えるときに直す
- #498 クラス名を繋ぐ `cx` を `shared/lib` へ下げる。#687 で `features/settings/lib/cx.ts` の1本になった。settings の外で要るようになったら下げる
- #499 `import type` だけの循環を `import-x/no-cycle` が拾わない。barrel を整理するときに数え直す
- #519 `failure-surfacing.md` §4 の抽出条件が、§4 自身が名指しする行を含まない。台帳を書き換えるときに直す
- #534 エンジンの起動の失敗の帯が、そこから開いた設定モーダルの上端に重なる（推測）。実機で重なりを確認してから直す

### 色の段と重なりの塗り順（親の #281 から）

- #160 SCSS の `@use` の書き方と BEM の命名を揃え、スケールの検査の `BASELINE` を0にする。2026-12-09 時点で `@use` の書き方の違いが2件、基準値が36件。値を寄せる画面を触るときに一緒に下げる
- 文字の薄さの段（閉じた #184）
- コントラスト検査の基準値を0にする（閉じた #185）
- 分岐選択の明るい面を畳む（閉じた #183）
- `z-index` の直値を段に載せる（閉じた #229）

### 検査が掛かっていない範囲（親の #286 から）

- 判定関数に cargo-mutants を掛ける。レビューで「空振りのテスト」が毎回出たため（閉じた #332）
- ワークツリーへのコミットが検証ゲートを通るかを確認し直す（閉じた #342）

### 文書が現物と違うことを機械で止める（親の #351 から）

機械化の追跡は `.claude/knowledge/mechanization-backlog.md` が持つ。

- L1 / L2 の判定を `docs/PREMISES.md` に反映する（閉じた #348）
- 公開の docs の `~/zermelo` の根拠を、外の読み手が検証できる形にする（閉じた #345）
- 推測を安全にする機構を足さない設計の記録（閉じた #339）
- 文書の lint（引用の照合、数え直し、シェル変数の代入、パスの死活、件数表現）
- 走査の床を実測に近づける
- `BookChoice.use_in_analysis` を、検討に限らない名前に改名する（対局も同じ欄で定跡を使うかを決めるようになった。#838）
- `RootErrorFallback` のアイコン（`lucide-react`）は `TitleBar` と同じものを読むので、そこが原因で root まで上がるとこの画面も落ちる。依存を外すかを確認する
- 設定の書き込み（`save_config` など）と `load_keybindings` を、Rust の側で書き先ごとに1本ずつ並べてから、メインスレッドの外へ移す（`src-tauri/tests/commands_are_async.rs` の `ON_THE_MAIN_THREAD`）
- 棋譜を保存すると、KIF では変化のある手の後ろの `+` が消え、KI2 では1行に並べた指し手の間の空白が1つに詰まる。直すかを決める（`src-tauri/tests/fixtures/kifu_save_round_trip.json` の `drift`）
- 棋譜検索を押して開くボタンを、サイドバーの上の行に足す。いまは ⌘O と Shift 2回でしか開けない（`docs/spec/screens/file-search.md`）。棋譜を探して開くのはサイドバーの役割（`docs/spec/screens/app-layout.md` の「領域の役割」）
- 左七枚落ち・右七枚落ち（JKF の `7_L`・`7_R`）の棋譜は、棋譜の情報で手合割が「この棋譜の局面」と出る。`HANDICAP_PRESETS`（`src/entities/kifu/model/handicap.ts`）に無いため。新規作成で選ばせるかと一緒に決める
- oxshogi 0.3.0 で入った `Position::parse_sfen`（理由を返す SFEN の読み手）・`jkfPresetToSFEN`・`positionToSFEN`・`pieceTypeToStringForBoard` に乗り換え、自前の SFEN の検査（`src-tauri/src/book/sfen/key.rs`）と局面の組み立てを消す（`docs/MIGRATION.md` の「oxshogi に足りないもの」、#236）
- 前の版の読み手との比べ（`previousReaderOpensSaved.check.test.ts`、`kifu/convert.rs` の `previous_version_reads`、dev-dependency の converter と tsshogi）を消すかを決める。`docs/MIGRATION.md` の自動の比べの5は「最後の周を載せた安定版を1つ出した後に消す」で、v0.5.0 は出ている
