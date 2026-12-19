# Changelog

形式は [Keep a Changelog](https://keepachangelog.com/ja/1.1.0/) に倣い、版は semver（上げ方は CLAUDE.md）。

## [0.3.14] - 2026-12-19

### 変更（文書のみ）
- フォルダの欄（components/folder-field.md）の操作から Alt+↓・Alt+↑ を外した。製品では修飾キーを付けた矢印をアプリのキーの割り当てに使う。「選択…」が OS の画面を待つ間は、焦点を外さないようボタンを無効にせず待ちの印を出す、と直した。状態の行を「製品の4か所で使う」にした
- 用語集に「保存先」「最近使った場所」「形式」を足し、使わない語に「保存先フォルダ」「最近の場所」「フォーマット」を置いた。製品の課題局面から作成の欄が「保存先フォルダ」「フォーマット」を名乗り、ほかの2つの画面と割れていた

## [0.3.13] - 2026-12-19

### 追加
- フォルダの欄（components/folder-field.md）を書いた。打って絞り込む欄と、横に OS のフォルダ選択を開く「選択…」。最近使った場所を一覧の先頭に出す。保存先のフォルダが97個あるワークスペースで、全部を平らに並べた選択では探しにくかった。利用者が3案（打って絞り込む・木から選ぶ・OS のフォルダ選択）から、打って絞り込む欄に「選択…」を添える組み合わせを選んだ（decisions/0009）

## [0.3.12] - 2026-12-16

### 変更（文書のみ）
- モーダルの置き方（components/modal.md）を書いた。上下の中央に置き、打つたびに中身の量が変わるもの（検索）は上端を止めて下へ伸ばす。棋譜検索で打つたびに入力欄が上下したため。利用者が見比べ（explorations/2026-12-16-modal-anchor/）で案1を選んだ（decisions/0008）

## [0.3.11] - 2026-12-12

### 追加
- 待ちの輪（components/spinner.md）と、semantic のトークン `duration.loop.spin`・`duration.loop.calm`・`size.wait.inline`・`size.wait.area`・`size.wait.stroke`・`opacity.wait.floor` を足した。利用者が3案（explorations/2026-12-12-spinner/）から A（細い輪）を選んだ（decisions/0007）

### 変更（文書）
- 待ちの語を `〜しています…` から `<対象>を<動作>中…` に変え、文で待たないことにした（content/voice-and-tone.md、patterns/status-and-feedback.md の「待ち」）
- 用語集の「読み込む」の使わない語に「取得中」「受信中」「読んでいます」を足した
- components/button.md の状態の表に「待ち」を足した（半透明にせず、語の左に待ちの輪）。patterns/status-and-feedback.md の「文言」に残っていた古い待ちの形を直した

## [0.3.10] - 2026-12-12

### 変更（文書のみ）
- 用語集（content/glossary.md）の「再起動する」の使わない語に「アプリを開き直す」を足した。対局を始める画面が、アプリの再起動を「アプリを開き直してください」と書いていたのを利用者が直した。棋譜やウィンドウを開き直す意味は別の語なので、アプリを立て直す意味だけを止める
- 用語集に「追加する」（使わない語: 足す）と「変更する」（使わない語: ボタン・見出し・印の「変える」）を足した。キーの割り当てのタブが「キーを足す」「変えた」と書いていたのを、利用者が見慣れた語にするよう決めた（voice-and-tone の「和語に開いた独自の言い方より、他のアプリで見慣れた語」）
- ボイスとトーン（content/voice-and-tone.md）の「文の形」に、通知と帯の見出しは句点を打たないことを足した。今回の対局を始める画面だけが見出しに句点を打っていて、利用者が取り去るよう決めた
- 表記ルール（content/writing-rules.md）に「画面の場所を指す」を足した。設定のタブを「「設定」の「エンジン管理」タブ」の形で指す。タブ名を誤った文（「設定の「エンジン」」）が入ったため

## [0.3.9] - 2026-12-12

### 追加
- 評価値のグラフ（components/eval-chart.md）と、系列の色の semantic トークン `color.chart.sente`・`color.chart.gote` を足した。製品の `docs/spec/features/eval-view.md` の「DS へ足すもの」が、推移のタブの前に足すよう求めていたもの。利用者が見本（explorations/2026-12-12-eval-graph/）を見て、点を直線で結ぶ描き方と、押すと盤が移る操作を選んだ。見本は色だけで2本を分けていたので、principles の「色だけに持たせない」に合わせて後手の点を四角にした

## [0.3.8] - 2026-12-11

### 変更（文書のみ）
- 時計（components/clock.md）を作り直した。次に減る数字を1つだけ `font.size.display` で大きく出し、持ち時間を使い切ったら秒読みを大きくする。置き場を駒台の脇にし、盤が別の棋譜の間も同じ場所に「対局の時計」と対局者名を添えて出す。利用者が対局の行の時計を見にくいと言い、3案から選んだ（decisions/0006、製品の ADR-0021）

## [0.3.7] - 2026-12-11

### 追加（文書のみ）
- 時計（components/clock.md）を足した。製品の `docs/spec/features/game-play.md` が、対局の画面の前に足すよう求めていたもの。動いている時計と止まっている時計を見た目で分け（製品の #586）、知らせの帯で覆わない（#587）。残り10秒以下で動いている時計は危険の文字色にする。製品の対局の行で使い始めた

## [0.3.6] - 2026-12-10

### 追加（文書のみ）
- 数の欄と増減（components/number-field.md）を足した。製品の `docs/spec/features/game-play.md` の「これからの要件」が、開始のダイアログ（持ち時間の時間・分・秒）の前に足すよう求めていたもの。並ぶ部品の共通の基準（高さ・枠・角・無効・不正）に揃え、増減は記号、単位は枠の外に置く。製品の `src/shared/ui/Form/NumberField.tsx` で使い始めた

## [0.3.5] - 2026-12-06

### 変更（文書のみ）
- キー（components/key.md）の「決まっていないこと」だった、変えられないキーの見せ方を決めた。キーの見た目のまま、前に鍵の記号を置く。押せるキーは Button の中にキーを入れる（製品の `docs/spec/features/keybindings.md` の判断 K36）。製品のキーの割り当てのタブで使い始めた

## [0.3.4] - 2026-12-06

### 変更（文書のみ）
- キー（components/key.md）を製品に入れた（`src/shared/ui/key/Key.tsx`）。最初に使うのは、続けて打つキーの続きを待つ間の表示（製品の `docs/spec/features/keybindings.md` の「続けて打つキー」）。規則は変えていない

## [0.3.3] - 2026-12-06

### 変更（文書のみ）
- 用語集の「使わない語」に「AI ライブラリ」「AI フォルダ」「AI 名」「検出されたAI」を移した。画面から消えたので、製品の `screenVocabulary.test.ts` が止める（製品の `docs/spec/features/settings-tabs.md`）
- 設定の行（components/settings-row.md）の「一覧は自分の中で送る」に例外を足した。上の閉じられる節を開いている間は、タブ全体を送り、続きの手掛かりもタブに付ける

## [0.3.2] - 2026-12-06

### 変更（文書のみ）
- 用語集の「AI ライブラリ」を「エンジンのフォルダ」に替え、「評価関数と定跡のフォルダ」を足した（製品の `docs/spec/features/settings-tabs.md`）。古い語は画面に残っているので、画面を替える PR で「使わない語」へ移す
- 用語集の末尾の「AI ライブラリはこの製品の語」を直した。利用者の決定が名指したのはプリセットだけだった
- 表記ルールの例を `AI ライブラリ` から `USI エンジン` にした

## [0.3.1] - 2026-12-06

### 追加
- 部品の文書：キー（components/key.md）。キーボードのキーを1つ見せる。値は既存のトークンだけで組み、トークンは足していない。製品にはまだ入れていない（キーの割り当ての設定のタブで使い始める）

## [0.3.0] - 2026-11-23

### 変更（見た目が全体で変わる）
- 方向を D2 にした（decisions/0005）。墨 `#171e20`・砂・銅 `#b07c55`（アイコンの色）。盤の周りは `#2c3639`。線は不透明。角は 0〜3px。重なりの影は、メニューとモーダルだけ
- 選んだものと局面の「いま」を分けた（patterns/selection.md）。選んだものは灰青、「いま」は銅の線と温かい塗り
- `color.accent.solid` をアイコンの暗い銅 `#8f6347` に（白文字 5.19:1）。`color.surface.field` を不透明にした
- 進めるボタンを、銅でなく砂色の枠と文字にした（銅は「いま」だけ）
- 盤の直前の手は、銅を薄く敷くだけにした（patterns/selection.md）。暗い銅・線・斜めの角は重ねない
- 局面の見本の駒を、作業画面の盤と同じ比にした（components/position-preview.md）
- 記号だけのボタンの列は、間隔を1つにする（components/button.md）
- 画面の撮影（`ds:screens`）に、揃わない間隔（`unevenGap`）と小さく描いた駒（`smallPiece`）を足した

### 追加
- `color.background.hover`・`selected`・`now`・`dock`・`dock-strip`、`color.text.strong`・`label`、`color.accent.bright`、`radius.0`
- 部品の文書：一覧の行、設定の行、知らせの帯、モーダル、札、区切りボタン、局面の見本
- 原則9（盤を先に置く）・10（箱を作らない）・11（溢れない）
- `ds:screens`：製品の画面を見本データで撮り、はみ出し・形の癖・固定値の違反を数える（screens/）。`ds:screens:selftest` は物差しの自己テスト。`--strict` で1件でもあれば失敗、`--engine webkit` で macOS の製品と同じ描き方
- `ds:compare`、`ds:compare:serve`：今の画面と案を、同じ窓の大きさで並べた1枚を作り、感想をファイルへ残す（compare/）
- explorations/2026-11-22-rework（1周目 A〜D、2周目 D2・D3。利用者は D2 を選んだ）

## [0.2.2] - 2026-11-08

### 変更（文書のみ）
- 比喩の「面」を「サーフェス」に替えた（製品の語。UI の土台はサーフェス）。「止める口」を「中止の操作」に替えた。製品の `designSystemWording.test.ts` が止める
- principles.md・patterns・トークンの説明の語をそろえた。値は変えていない

## [0.2.1] - 2026-11-08

### 変更（見た目が全体で変わる）
- 洗練の方向を C4 にした（decisions/0004）。枠を深く冷たい緑黒に、文字を冷たい砂に、銅を `#a8805f`（文字 `#c8a07c`）に。角丸の役割を一段絞り、面の影を外した
- 説明文 × 持ち上げた面（4.32:1）と、失敗の文字 × 本文の背景（4.39:1）が 4.5:1 を割っていたのが、この値で直った。contrast-pairs.json にこの2組と、盤の面・失敗を伝える箱の組を足した

### 追加
- `color.background.stage`（盤と駒台を置く面。ペインから半段沈める）、`font.family.heading`（題）、`font.family.label`（見出しと注記。等幅）
- explorations/2026-11-08-*（A〜D、C2〜C5）と比較の文書

## [0.2.0] - 2026-11-08

### 追加
- dist/scss/_tokens.scss：製品が読む SCSS。値そのもの（CSS 変数ではない）で、文字・間隔・角丸は 10px 基準の rem。製品は `rgba(<トークン>, 透明度)` のようにコンパイル時に値を使うため
- content/glossary.md に「将棋 GUI の語」の表（製品の design-language.md から移した）
- `z` の説明に重なりの並び順（トークンを持たない層も含む）。工程2で写し漏らしていた

### 変更
- principles.md の原則4に「読むペインは本文の背景の上で詰める」を足した（写し漏れ）
- 置き場を製品のリポジトリの `design-system/` に移した
- SKILL.md の「利用先での前提」とモード A、docs/consumer-claude-md.md を製品の実際（SCSS、`index.scss` の名前、`src/shared/ui/` の部品、テーマ1つ）に合わせた

## [0.1.0] - 2026-11-08

### 変更（トークン名の削除・改名を含む）
- 値を製品の今の画面（src/index.scss）から写した基準線にした。色は sunken / default / canvas の面、text の4段、accent・commit・feedback（info / warning / danger / fatal）、border の3段。文字は用途の8段（hint〜hero）、太さ4段、間隔と角丸は 2px 刻み、角丸の役割名、動き7段、重なり、影（decisions/0003）
- テーマを1つにした。themes/dark.tokens.json を消した
- 固定値を製品に合わせた：文字の下限を本文 13px・全体 11px、行間の下限を外した、フォーカスを銅の1本のリング（#c29a78）にした（ユーザーの承認。decisions/0003）
- Button の見本・例・プレビュー・DESIGN.md の生成を新しいトークン名に合わせた。Button の部品トークンの割り当ては仮

### 追加
- 製品の規則を写した：principles.md（7原則と Do's and Don'ts）、content/（ボイスとトーン、表記、用語集）、components/_index.md（入力の種類から部品、並ぶ部品の共通の基準）、components/button.md（4つの役割、ホバーの向き）、patterns/（状態と失敗の見せ方、選択の見せ方、未決の問い）、references/product-references-2026-11.md


### 変更
- 汎用の土台（upstream）から製品専用に複製した。ブランド名・スキル名・パッケージ名を lumen.config.json と手書きの文書で替えた。CSS の接頭辞は upstream に合わせて `lm` のまま

### 追加
- references/current-screens-2026-11-08/：移行前の製品の画面16枚と一覧、実測の色
- brief.md v0.2：製品側の既存の決定と利用者の発言、モード B の質問への回答（コンセプト・性格の軸・成功を判定する目・避けたいもの）を埋めた

## [0.0.0] - 2026-11-08

### 追加
- リポジトリの器：スキル（SKILL.md）、保守規約（CLAUDE.md）、利用先向けルール（docs/consumer-claude-md.md）
- トークンの3層（base / semantic / component）を DTCG 2025.10 で。値はすべて仮（グレーの階調、4px 基数の余白、OS 標準書体）
- 固定値（locked.json）：フォーカス表示の二重リング、本文 16px・行間 1.5 の下限、コントラスト基準
- light / dark テーマ（`[data-theme]`）
- Button の見本（React + 素の CSS）
- ds:build / ds:check / ds:shot / ds:eval
- 判断記録 0001（構造）、0002（フックと CI の TODO）
