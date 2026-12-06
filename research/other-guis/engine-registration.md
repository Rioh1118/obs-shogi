# エンジンを足す口と、その口の置き場（2026-12-06）

**エンジンを足すとき利用者が何を選ぶか、その口が画面のどこにあるか、置き場のフォルダを何と呼ぶか**の事実。
方針は書かない。規律と等級は `research/README.md`、ライセンスの扱いは同じディレクトリの `README.md` に従う。

取得日は **2026-12-06**。ソースの3件は、そのコミットのソースを読んで確かめた。実行はしていない。

| 対象 | 取り方 | 版 |
| --- | --- | --- |
| ShogiHome | ソース | `sunfish-shogi/shogihome` `1decfc57` |
| En Croissant | ソース | `franciscoBSalgueiro/en-croissant` `b2d38a3b` |
| cutechess | ソース | `cutechess/cutechess` `5e84232b` |
| 将棋所 | 公式マニュアル | 下の節に書く |
| ShogiGUI | 公式マニュアル | 下の節に書く |

- ShogiHome の版は `1decfc57bd1643004cb1b28f96ffc9917f10d1c6`（2026-12-05 コミット）
- En Croissant の版は `b2d38a3bf466ab0ba2d7ce341276270a3d01e36f`（2026-11-29 コミット）
- cutechess の版は `5e84232be4546aaedc9d87a96c91867a1da06ada`（2026-07-14 コミット。`cutechess.md` と同じ版）

## ShogiHome

### 足す口

- [確定] エンジン管理のダイアログの「ファイルから追加」（`addFromFile`）で、**実行ファイルを1つ選ぶ**。
  `add` は `api.showSelectUSIEngineDialog()` でパスを受け、`getUSIEngineInfo(path, …)` で問い合わせて
  `addEngine` する（`src/renderer/view/dialog/USIEngineManagementDialog.vue:214-231`）
- [確定] ほかに「ダウンロード」（`downloadEngines`。ネイティブ版だけ）がある（同 61-63 行）。
  一覧が空のときは「エンジンが登録されていません。」と「エンジンをダウンロード」を出す（同 20-24 行、
  `src/common/i18n/locales/ja.ts:488,493`）
- [確定] ダウンロードしたエンジンの置き場は `<ポータブル版の実行ファイルの場所 か userData>/engines` で、
  アプリが決める（`src/background/usi/wasm/install.ts:54-56` の `getEnginePackagesDir`）。
  利用者が選ぶ欄は、アプリ設定の全タブに無い（探した場所: `AppSettingsDialog.vue` と `USIEngineManagementDialog.vue`。大文字小文字を区別しない検索語 `engineDir` `enginesDir` で0件）

### 口の置き場

- [確定] メニュー「設定」の下に3つ並ぶ。「アプリ設定」（`Cmd/Ctrl+,`）、「エンジン設定」（`Cmd/Ctrl+.`）、
  棋譜データベース（`src/background/window/menu.ts:432-438`、`ja.ts:259,350`）
- [確定] エンジンの一覧は**アプリ設定のタブではなく、別のダイアログ**。ダイアログの題は「エンジン管理」
  （`engineManagement`、`ja.ts:470`。`USIEngineManagementDialog.vue:3`）
- [確定] アプリ設定のタブは9つ（ウェブ版を除く）。表示 / 音 / 操作 / 棋譜 / 定跡 / USIプロトコル /
  評価値・期待勝率・読み筋 / アプリバージョン / 開発者向け（`AppSettingsDialog.vue:898-913`、
  `ja.ts:54,311,353,632,633,341,383,622,345`）
- [確定] 「USIプロトコル」タブはエンジン全体に効く値だけを持つ（起動を待つ時間、オプション名の翻訳、数の書き方）。
  エンジンの一覧は持たない（`AppSettingsDialog.vue:631-663`）
- [確定] 「アプリバージョン」タブは版と更新の確認を持つ（`AppSettingsDialog.vue:757-774`）

### 評価関数・定跡

- [確定] 評価関数と定跡のファイルは、エンジンのオプション（`filename` 型ほか）として、エンジンの設定ダイアログで選ぶ。
  GUI 独自のフォルダの決まりは無い。オプションの型に `filename` がある（`src/common/settings/usi.ts:21`）。
  探した場所: `AppSettingsDialog.vue` と `USIEngineManagementDialog.vue`。大文字小文字を区別しない検索語 `evaldir` `bookdir` `eval_dir` で0件。
  アプリ設定の「定跡」タブは ShogiHome 自身の定跡の読み方（`bookBackend` など）で、エンジンに渡すファイルではない（`AppSettingsDialog.vue:557-630`）

## En Croissant

### 足す口

- [確定] エンジンのページの「Add Engine」ダイアログに、Download / Cloud / Local の3つのタブ
  （`src/components/engines/AddEngine.tsx:84-86`）。Local は **実行ファイルを1つ選ぶ**
  （Local のタブが描く `src/components/engines/EngineForm.tsx:44-56` の「Binary file」の欄。`open({ multiple: false, … })`。
  文言は `src/translation/en-US.json:292-293`）
- [確定] Download で取ったエンジンは「Engines directory」に置く（`AddEngine.tsx:217-227` の `getEnginesDir`）
- [確定] 一覧が空のとき「No engines installed」「Add an engine to get started」、解析の欄では
  「No engines installed. Please Add an engine first.」（追加への口つき）を出す（`en-US.json:302-306`）

### 口の置き場

- [確定] エンジンは左の縦の並び（Sidebar）の1項目「Engines」（`/engines`）で、設定（`/settings`）とは別のページ
  （`src/components/Sidebar.tsx:41-49,68`）
- [確定] 設定のタブは9つ。board / inputs / anarchy / appearance / sound / keybinds / directories / repertoire / privacy
  （`src/components/settings/SettingsPage.tsx:880-906`）
- [確定] 「Directories」タブ（「Customize the directories used by the app」）は、アプリが使うフォルダを4つ並べる。
  Files directory / Databases directory / Engines directory / Puzzles directory
  （`SettingsPage.tsx:594-680`、`en-US.json:593-602`）
- [確定] 「Engines directory」の説明は「This is where your engine binaries and configuration are stored」
  （`en-US.json:597-598`）

### 呼び名

- [確定] 置き場の呼び名は「Engines directory」。棋譜の置き場は「Files directory」で、どちらも「<中身> directory」の形
- [確定] 日本語の翻訳ファイルは無い（`src/translation/` に `ja-JP.json` が無い）

## cutechess

### 足す口

- [確定] エンジンの設定ダイアログの「Basic」タブで、「Command」に実行ファイルを、「Working Directory」に作業フォルダを
  それぞれ「Browse...」で選ぶ（`projects/gui/ui/engineconfigdlg.ui:21-85`）

### 口の置き場

- [確定] 「Settings」ダイアログのタブは4つ。General / Engines / Games / Tournaments
  （`projects/gui/ui/settingsdlg.ui:30,234,256,281`）
- [確定] **エンジンの一覧（`EngineManagementWidget`）は Settings の「Engines」タブの中にある**（`settingsdlg.ui:232-251`）

### 呼び名

- [確定] 置き場のフォルダを1つ決める仕組みは無い。エンジンごとに「Working Directory」を持つ（`engineconfigdlg.ui:67`）

## やねうら王（エンジン側のフォルダの決まり）

- [確定] 評価関数は `EvalDir`、定跡は `BookDir` のオプションが指すフォルダから読む。既定は `eval` と `book`
  （`yaneurao/YaneuraOu` `2deff5b2`）。`EvalDir` の `eval` は評価関数を埋め込まないビルド（`NNUE_EMBEDDING_OFF`。
  `Makefile` の既定 `EVAL_EMBEDDING = OFF`）のときで、埋め込むと `<internal>`（`source/eval/nnue/evaluate_nnue.cpp:64-69`）。
  `BookDir` は WASM 版だけ `.`（`source/book/book.cpp:1351,1354`）。obs-shogi の `<名前>/eval/` と `<名前>/book/` は、この名前と同じ

## 将棋所

版: 配布ページの最新は 5.7.0（2025/06/14）。Mac 版は 2.7.1（2026/02/07）。出典は `http://shogidokoro2.stars.ne.jp/` 配下。
公式の文面そのものを `[確定]`、そこから読み取ったことを `[推定]` とした。

### 足す口

- [確定] エンジン管理ダイアログの「追加...」でファイル選択ダイアログが開き、**実行ファイルを1つ選ぶ**。
  「『追加...』ボタンを押すと、エンジン選択ダイアログが表示されます。……Lesserkaiを選んで『開く』ボタンを押します。
  するとエンジンが登録されます。」（`usage.html` の「エンジン管理」）
- [確定] 選べる種類は `.exe` `.jar` `.bat` `.cmd`（`usage.html` の画像 `images/ChooseEngine.png`）
- [確定] Mac 版も同じ。「『追加...』ボタンを押して、エンジン選択ダイアログで、先ほどのフォルダにあるエンジンのファイルを
  選んで開きます。」（`mac/registerengine.html`）

### 口の置き場

- [確定] 「対局」メニューの「エンジン管理...」で開く、独立したダイアログ（`usage.html` の「エンジン管理」）
- [確定] アプリ全体の設定は「表示」メニューの「設定...」で開く「表示設定ダイアログ」。タブの無い1枚で、
  エンジンの登録とオプションの項目は無い。エンジンに関わるのは思考内容の表示と記録の項目だけ
  （`usage.html` の「表示設定ダイアログ」、画像 `images/ViewPref.png`）

### 評価関数・定跡

- [確定] エンジンが送るオプションを、エンジン設定のダイアログで書き換える。`filename` 型には
  ファイル選択ボタンが付き、選んだファイルの絶対パスが値になる（`usi.html` の「option」）
- [確定] 評価関数や定跡を替えるときは、エンジン設定を複製して切り替える。「同じエンジンで評価関数や定跡のファイルを
  変える場合など、設定内容が異なるものを複数保持して、切り替えて使うことができます」（`usage.html`。5.6.0 から）

### 呼び名

- [確定] 配布物に「Engine」フォルダがあり、付属のエンジンが入っている（`usage.html`、画像 `ChooseEngine.png`）
- [推定] 「エンジンはここに置く」という決まりの呼び名ではない（根拠: 登録は任意の場所の実行ファイルを選ぶ方式で、
  Mac 版の手順は展開したフォルダを「Macの適当な場所に移動」させる。`mac/registerengine.html`）

### 初めての人への案内

- [確定] 公式サイトのマニュアル（`usage.html` の「ダウンロードと展開」「エンジン管理」、`mac/registerengine.html`）
- [判定不能] アプリの画面の中の案内の文面は無い（探したページ: `usage.html` `function.html` `download.html`
  `history.html` `enginecaution.html` `translate.html`）

## ShogiGUI

版: 配布ページの最新は 0.0.8.8（2026/7/1）。マニュアルは Google Sites（`https://sites.google.com/site/shogigui/`）。
[推定] マニュアルは 0.0.7.x 以前の版の記述（根拠: 必要環境が .NET 4.5 で、トップの「ver 0.0.7.30まで」の条件と同じ。
ページの更新時刻が 2021-11-07）。

### 足す口

- [確定] **実行ファイルを1つ選ぶ。**「ファイルを開くダイアログが表示されるので、将棋エンジンの実行ファイルをを選択して、
  開くボタンを押します。」（`マニュアル/将棋エンジン設定`。原文のまま）

### 口の置き場

- [確定] 「ツール」メニューの「エンジン設定」で開く「エンジン一覧ダイアログ」。「ツールメニューからエンジン設定を選択します。」
  「エンジン一覧ダイアログが表示されるので、追加ボタンを押します。」（`マニュアル/将棋エンジン設定`）
- [確定] ボタンは「追加」「設定」「削除」（`マニュアル/リファレンス/ツールメニューエンジン設定`）
- [確定] アプリ全体の設定は「ツール」メニューの「オプション」で開く「設定ダイアログ」。タブは一般・デザイン・サウンドの3つ
  （`マニュアル/リファレンス/ツールメニュー-オプション`）。エンジン設定は同じメニューの別の項目
- [判定不能] 設定ダイアログの各タブの中身は画像だけで、文面が無い。最新版でタブが増えたかも分からない

### 評価関数・定跡

- [確定] エンジンの設定ダイアログで項目を書き換える（`マニュアル/将棋エンジン設定`）
- [判定不能] `EvalDir` `BookFile` `評価関数` の語は、マニュアルのどのページの文面にも無い（検索語: EvalDir、BookFile、評価関数、eval、フォルダ）
- [確定] 定跡は GUI が自分の仕組みを持つ。「定跡メニュー->定跡管理」で定跡ファイルを登録し、対局で選ぶとエンジンの定跡の代わりに使う
  （`マニュアル/定跡`）

### 呼び名

- [判定不能] エンジンを置くフォルダの呼び名は、公式の文面に無い（探したページと語は上の「評価関数・定跡」と同じ）

### 初めての人への案内

- [確定] 公式サイトのマニュアル。アプリのヘルプメニューの「使い方」がブラウザでマニュアルを開く。
  「使い方　ShogiGUIの使い方をブラウザで開きます。」（`マニュアル/メニュー`）
