# Tauri と WebView がキーをどう渡すかの事実（取得日 2026-12-06）

Tauri の窓で、ネイティブのメニューのキーとページの keydown のどちらが先に受けるか、メニューが無いと何が効かなくなるか、
Windows と Linux でメニューのキーがどう処理されるかを、ソースと macOS の試作で確かめた。方針と推奨は書かない。

等級の意味は `research/README.md` のとおり。[確定] のうち「試作」と書いたものは、下の試作で観測したことで、
**実機のキーボードを押したのではなく、OS に合成の打鍵を送った結果**。ソースの [確定] は、そのソースを読んで確かめたもので、実行はしていない。

出典の書き方: crate は「名前@版、パス、行番号（L）」。行番号はその版のファイルの行。

## 版

obs-shogi の `src-tauri/Cargo.lock`（`origin/main` f14a1afc）が固定している版を、crates.io から取得済みの手元のソース（`~/.cargo/registry/src/`）で読んだ。

- tauri 2.12.7（Apache-2.0 OR MIT）
- tauri-runtime-wry 2.12.5（Apache-2.0 OR MIT）
- tauri-utils 2.10.4（Apache-2.0 OR MIT）
- wry 0.57.3（Apache-2.0 OR MIT）
- tao 0.37.3（Apache-2.0）
- muda 0.20.0（Apache-2.0 OR MIT）

V5 だけは GitHub のソースを `gh api` で読んだ。

- tauri-plugin-prevent-default、`ferreira-tb/tauri-plugin-prevent-default`、main の 41586fba7891cc12f2ec752a6013e5980f902fa3（リポジトリの最後の push は 2026-10-05）、MIT。短い名前は `prevent-default`

## 試作

- リポジトリの外に、上の版を使う最小の Tauri のアプリを作った。コミットしていない
- 窓は obs-shogi と同じく枠なし（`decorations: false`）。V2-5 と V2-9 では、比べるために枠ありでも試した
- ページは window に capture の keydown の受け口を置き、受けたキーをコマンドで Rust へ送って記録する。
  Rust は、メニューの項目の出来事、窓の出来事（`CloseRequested`・`Destroyed`・`Focused`）、実行の出来事（`ExitRequested`・`Exit`）を時刻つきで記録する
- 打鍵は System Events の `keystroke` と `key code`（osascript）で送った。V2-9 では CGEvent（JXA）でも送った
- メニューは3通り
  - 自前: アプリのメニュー（設定 ⌘,、隠す、終了）、File（新規 ⌘N、検索 ⌘F、前へ ⌘←、窓を閉じる）、Edit（取り消し、やり直し、切り取り、コピー、貼り付け、すべて選択）
  - 既定: Tauri の既定のメニュー（V1-2）。obs-shogi はいまこれ
  - なし: `enable_macos_default_menu(false)` にして、メニューを作らない
- 機械: macOS 27.2.1（ビルド 26B7131）

## 事実

### V1 Tauri の既定のメニュー

- V1-1 [確定] 既定のメニューを入れるのは macOS だけで、アプリがメニューを渡しておらず、`enable_macos_default_menu` が真のとき。この設定の既定は真。
  - 出典: tauri@2.12.7 src/app.rs L1683、L2143-2153、L2409-2414
- V1-2 [確定] 既定のメニューの中身（macOS）: アプリ名のメニュー（About、Services、Hide、Hide Others、Quit）、File（Close Window）、Edit（Undo、Redo、Cut、Copy、Paste、Select All）、View（Fullscreen）、Window（Minimize、Maximize、Close Window）、Help（macOS では空）。
  - 出典: tauri@2.12.7 src/menu/menu.rs L141-240
- V1-3 [確定] 既定の項目のキーは muda が決める。macOS では Copy ⌘C、Cut ⌘X、Paste ⌘V、Undo ⌘Z、Redo ⇧⌘Z、Select All ⌘A、Minimize ⌘M、Hide ⌘H、Hide Others ⌥⌘H、Close Window ⌘W、Quit ⌘Q、Fullscreen ⌃⌘F。Maximize、About、Services にキーは無い。V1-2 のメニューが取るキーは、この12個。
  - 出典: muda@0.20.0 src/items/predefined.rs L617-677
- V1-4 [確定] macOS 以外では、muda の既定の項目のキーは Redo が Ctrl+Y、Close Window が Alt+F4 で、Quit にキーは無い。Copy・Cut・Paste・Undo・Select All・Minimize は Ctrl に読み替わる。キーは文字ではなく物理のキーの位置（`Code`）で持つ。
  - 出典: muda@0.20.0 src/items/predefined.rs L617-677、L680 から（`physical_accelerator`）

### V2 macOS でメニューとページのどちらが先に受けるか（試作）

- V2-1 [確定] 自前のメニューで、⌘,、⌘F、⌘N、⌘← を押すと、ページの keydown とメニューの項目の両方が動き、記録にはページの keydown が先に残った。フォーカスが文字の欄の外でも、文字の欄（`input`）の中でも同じだった（文字の欄で試したのは ⌘, と ⌘F）。
  - 出典: 試作。どちらの記録も非同期に届くので、記録の順だけでは受けた順を言えない。順の根拠は V2-2
- V2-2 [確定] ページが keydown で `preventDefault` を呼ぶと、メニューの項目は動かなかった。⌘,、⌘F、⌘N、⌘← の自前の項目も、既定の項目の Copy（⌘C。`copy` の出来事が起きなかった）も同じ。既定のメニューで ⌘Q に `preventDefault` を呼ぶと、アプリは終わらなかった。
  - 出典: 試作
- V2-3 [確定] wry は、WebView を入れる親の view で `keyDown:` を上書きし、受けた打鍵をメインメニューの `performKeyEquivalent:` に渡す。WebView 自身の `performKeyEquivalent:` は、子の WebView のときだけ NO を返し、それ以外は WKWebView のものをそのまま呼ぶ。
  - 出典: wry@0.57.3 src/wkwebview/class/wry_web_view_parent.rs L27-35、src/wkwebview/class/wry_web_view.rs L44-56
- V2-4 [推定] V2-2 の結果は、WKWebView がまずページに打鍵を渡し、ページが止めなかった打鍵だけが親の view（V2-3）を経てメニューへ届く、という流れで説明がつく。
  - 根拠: V2-3 のソースと、V2-1・V2-2 の観測。WebKit のソースは読んでいない
- V2-5 [確定] いまの obs-shogi と同じ形（既定のメニュー、枠なし）で ⌘W を押すと、ページに keydown が届くだけで、窓は閉じず、`CloseRequested` も起きず、アプリは動き続けた。枠ありにして同じことをすると、`CloseRequested`、`Destroyed`、`ExitRequested`、`Exit` の順に起き、アプリが終わった。
  - 出典: 試作
- V2-6 [確定] tao は、枠なしの窓を Borderless・Resizable・Miniaturizable の形で作り、閉じるボタン（Closable）とタイトルバー（Titled）を付けない。枠ありでは Closable・Miniaturizable・Resizable・Titled の形で作る。
  - 出典: tao@0.37.3 src/platform_impl/macos/window_delegate.rs L196-208
- V2-7 [推定] 枠なしで ⌘W が効かないのは、既定の Close Window が窓の閉じるボタンを押す動作を真似るもので、枠なしの窓にはそのボタンが無いため。
  - 根拠: V2-5 で枠の有無だけが結果を分けたことと、V2-6 のソース。Apple の文書は開いていない
- V2-8 [確定] 同じ形で ⌘M を押すと、窓はしまわれなかった（System Events で読んだ `AXMinimized` が false）。⌘H では、アプリが隠れた（`Focused(false)`）。⌘Q では `Exit` だけが起き（`ExitRequested` と `CloseRequested` は起きない）、プロセスは終了コード 0 で終わった。
  - 出典: 試作
- V2-9 [確定] 同じ形で ⌃⌘F（既定の Fullscreen）を2回押しても、窓は全画面にならなかった（`AXFullScreen` は2回とも false）。
  枠ありにすると、1回目で全画面になり（`AXFullScreen` が true、`Resized` が起きた）、2回目で戻った。
  - 出典: 試作。Tauri の窓の API（`setFullscreen`）で枠なしの窓を全画面にできるかは試していない
- V2-10 [確定] メニューが無いと、文字の欄で ⌘V を押しても `paste` の出来事は起きず、⌘Z でも取り消されなかった。⌘Q と ⌘W も何も起こさなかった。どれもページに keydown は届いた。既定のメニューがあると、⌘Z で打った文字が取り消された。
  - 出典: 試作
- V2-11 [確定] 文字の欄で Ctrl+A と Ctrl+E を押すと、ページに keydown が届いた後、カーソルが行の頭と末尾へ動いた（`research/file-search/keys-and-scanning.md` の K10 の AppKit の割り当てのとおり）。
  - 出典: 試作（既定のメニュー）
- V2-12 [判定不能] 文字の欄で ⌘← を押したときの動き。合成の打鍵では、ページに keydown が届かず keyup だけが届き、カーソルも動かなかった。⌘← の自前の項目があってもなくても同じで、文字の欄の外ではページに keydown が届いた（V2-1）。実機のキーボードの打鍵でも同じかは分からない。
  - 試した方法: osascript の `key code 123 using {command down}`、JXA の CGEvent（キーコード 123、フラグ 0xb00100）
- V2-13 [確定] 枠なしの窓で、自前の項目「しまう」（`CmdOrCtrl+M`。押されたら Tauri の窓の `minimize()` を呼ぶ）は効いた。
  ⌘M でページの keydown の後にメニューの出来事が届き、`minimize()` は `Ok` を返し、`AXMinimized` は true になった。既定の Minimize（V2-8）と違う
- V2-14 [確定] 枠なしの窓で、自前の項目「拡大/縮小」（キー無し。押されたら `is_maximized()` を見て `maximize()` か `unmaximize()` を呼ぶ）は効いた。
  System Events で項目を押すと、窓が画面の大きさに広がった（`Resized` が続いた）
- V2-15 [確定] 自前の項目に `CmdOrCtrl+Shift+Slash`（⌘? のつもり）を付けると、メニューには「⇧⌘/」と出た（`AXMenuItemCmdChar` は `/`、修飾は Shift と ⌘）。
  ⇧⌘/ を押すと、ページには keydown（`key` は `/`、`code` は `Slash`、Shift と ⌘）が届いたが、**メニューの項目は動かなかった**。
  Apple のアプリの「⌘?」は、`AXMenuItemCmdChar` が `?` で、修飾は ⌘ だけ（V6-3）
- V2-16 [推定] V2-15 で項目が動かないのは、AppKit が Shift を含めた文字（`?`）と項目のキー（`/`）を比べて合わないため。
  - 根拠: V2-15 の表示と結果だけ。AppKit のソースは読めないので確かめていない。Shift を含まない ⌘,（V2-1）は動く

### V6 macOS の標準のメニューの語（実機）

macOS 27.2.1 の日本語の環境で、Apple のアプリのメニューの題とキーを System Events（`AXMenuItemCmdChar`・`AXMenuItemCmdModifiers`）で読んだ。
修飾の数は、0 が ⌘、1 が ⇧⌘、2 が ⌥⌘、4 が ⌃⌘、8 が ⌘ 無し。

- V6-1 [確定] メモのアプリのメニュー: 「メモについて」「設定…」（⌘,）「サービス」「メモを非表示」（⌘H）「ほかを非表示」（⌥⌘H）「すべてを表示」「メモを終了」（⌘Q）。
  Finder も「Finderについて」「設定…」（⌘,）「Finderを非表示」「ほかを非表示」「すべてを表示」。アプリの名前と語の間に空白を入れない
- V6-2 [確定] Finder の「編集」: 「取り消す」（⌘Z）「やり直す」（⇧⌘Z）「カット」（⌘X）「コピー」（⌘C）「ペースト」（⌘V）「すべてを選択」（⌘A）。
  「ウインドウ」: 「しまう」（⌘M）「拡大/縮小」（キー無し）。「表示」: 「サイドバーを非表示」（⌃⌘S）、「フルスクリーンにする」（地球儀のキーと F。⌘ 無し）
- V6-3 [確定] Finder の「ヘルプ」の「Macユーザガイド」は ⌘?（`AXMenuItemCmdChar` が `?`、修飾は ⌘ だけ）。メモの「メモヘルプ」にはキーが無い
- V6-4 [確定] Finder の「ファイル」: 「開く」（⌘O）「ウインドウを閉じる」（⌘W）、新規の項目は ⌘N。
  「ウインドウを巡回」のキーは `@` と出た。この機械のキーボードの配列では、US の「`」の位置のキーが `@` だから（推定。配列の設定は読んでいない）

### V3 Windows（ソース）

- V3-1 [確定] Windows では、Tauri はメニューを窓ごとに付ける（muda の `init_for_hwnd_with_theme`。中で `SetMenu`）。Linux では、muda が GtkMenuBar を作り、窓の中の縦の箱（`default_vbox`）に入れる。
  - 出典: tauri@2.12.7 src/window/mod.rs L1380-1401、muda@0.20.0 src/platform_impl/windows/mod.rs L280、src/platform_impl/gtk/mod.rs L114-140（GtkMenuBar を作る所まで）、L153、L170-173（縦の箱に `pack_start` で入れる）
- V3-2 [確定] Windows のメニューのキーは、Tauri がアプリのメッセージループに差し込む関数（`msg_hook`）で、メッセージごとに `TranslateAcceleratorW` に通して処理する。キーの表は muda が `CreateAcceleratorTableW` で作る。
  - 出典: tauri@2.12.7 src/app.rs L2462-2479、muda@0.20.0 src/platform_impl/windows/mod.rs L82、L257
- V3-3 [確定] wry の WebView2 の部分は、WebView2 の `AcceleratorKeyPressed` を購読していない。
  - 探した場所と検索語: wry@0.57.3、tauri-runtime-wry@2.12.5、tauri@2.12.7、tao@0.37.3、muda@0.20.0 の src/ を `AcceleratorKey` で検索。当たったのは wry の `SetAreBrowserAcceleratorKeysEnabled`（V3-5）だけ。ほかに webview2-com@0.39.1 の型の定義に当たった
- V3-4 [未確認] WebView2 にフォーカスがあるとき、V3-2 のメニューのキーが動くか。WebView2 の打鍵がアプリのメッセージループを通るかで決まる。Windows の機械で試していない
- V3-5 [確定] wry は WebView2 の設定で、ページの拡大縮小のキー（`IsZoomControlEnabled`）を `zoom_hotkeys_enabled` に、開発者ツール（`AreDevToolsEnabled`）を `devtools` に合わせる。ブラウザのキー（`AreBrowserAcceleratorKeysEnabled`）は `browser_accelerator_keys` が偽のときだけ止め、その既定は真（WebView2 の既定と同じ）。
  - 出典: wry@0.57.3 src/webview2/mod.rs L671-697、src/lib.rs L1754-1771、L1796-1804
- V3-6 [確定] Tauri は wry の `browser_accelerator_keys` を設定する口を持たない。何もしなければ、WebView2 のブラウザのキーは既定のまま（有効）になる。
  Tauri の `with_webview` から WebView2 の設定に触る道はある（V5-3）。
  - 探した場所と検索語: tauri@2.12.7 と tauri-runtime-wry@2.12.5 の src/ を `browser_accelerator` で検索。当たりなし
- V3-7 [確定] Tauri の設定 `zoomHotkeysEnabled` の既定は偽で、wry の `with_hotkeys_zoom` に渡る。wry の文書は、この設定を macOS・Linux では「Unsupported」とする。一方で tauri-utils の設定の文書は、真にしたとき、Windows では WebView2 の `IsZoomControlEnabled` を切り替え、macOS と Linux では ctrl/command と -/= で20%ずつ拡大縮小する polyfill をページに注入すると書く（`webview:allow-set-webview-zoom` の権限が要る）。obs-shogi の `src-tauri/tauri.conf.json` はこの設定を書いていないので、どの OS でも入らない。
  - 出典: tauri-utils@2.10.4 src/config.rs L2196-2199、L2203、L2456、tauri-runtime-wry@2.12.5 src/lib.rs L4747、wry@0.57.3 src/lib.rs L582-590
- V3-8 [確定] Tauri は、開発者ツールをデバッグのビルドか `devtools` の機能のときだけ有効にする。obs-shogi は Tauri の機能を何も足していない（`src-tauri/Cargo.toml` の `features = []`）。
  - 出典: tauri-runtime-wry@2.12.5 src/lib.rs L5154-5157、Cargo.toml の `devtools` の機能
- V3-9 [推定] obs-shogi のリリースのビルドでは、WebView2 の開発者ツールを開くキーは何もしない。
  - 根拠: V3-5 と V3-8。Windows で試していない

### V5 Tauri のアプリがブラウザのキーを止める方法（公開のプラグイン）

tauri-plugin-prevent-default（`ferreira-tb/tauri-plugin-prevent-default`）を読んだ。obs-shogi の依存ではない。

- V5-1 [確定] このプラグインは「ブラウザの既定のショートカット」を止めるために、ページに script を差し込み、`window` の keydown で、表にあるキーと修飾キーの組に当たれば `preventDefault()` を呼ぶ。
  - 出典: prevent-default@41586fba assets/script.js L1-44、src/lib.rs L255-316
- V5-2 [確定] 既定で止めるキーの表: 検索（Ctrl+F、Ctrl+G、Ctrl+Shift+G、F3）、キャレットブラウズ（F7）、開発者ツール（Ctrl+Shift+I）、ダウンロード（Ctrl+J）、フォーカスの移動（Shift+Tab）、
  再読み込み（F5、Ctrl+F5、Shift+F5、Ctrl+R、Ctrl+Shift+R）、ソースの表示（Ctrl+U）、開く（Ctrl+O）、印刷（Ctrl+P、Ctrl+Shift+P）。ほかに右クリックのメニューを止める。表は OS で分けていない。
  - 出典: prevent-default@41586fba src/lib.rs L28-50、L273-316
- V5-3 [確定] Windows では、Tauri の `with_webview` で WebView2 の controller を取り、`ICoreWebView2Settings3` の `SetAreBrowserAcceleratorKeysEnabled` などを呼ぶ選択肢を持つ（機能 `platform-windows`）。README はこのプラグインが Tauri 2.12 以上を要ると書く。
  - 出典: prevent-default@41586fba src/platform/windows.rs L26-35、L136-185、README.md の「Platform-specific options」の「Windows」と「Supported Tauri Version」
- V5-4 [推定] ページの keydown で `preventDefault()` を呼べば、V5-2 のキーの WebView の動きは止まる。
  - 根拠: V5-1 の作りがそれを前提にしている。どの WebView のどのキーで効くかを、このプラグインの文書は書いていない。Windows と Linux では試していない

### V4 Linux（ソース）

- V4-1 [確定] muda は GTK で、メニューのキーを窓に付けた `gtk::AccelGroup` に登録する。
  - 出典: muda@0.20.0 src/platform_impl/gtk/mod.rs L128、L402、L495
- V4-2 [確定] Tauri の `hide_menu`（窓のメニューを隠す）は、macOS では「Unsupported」。
  - 出典: tauri@2.12.7 src/window/mod.rs L1451-1456
- V4-3 [未確認] GTK のメニューのキーと WebKitGTK のページの keydown のどちらが先に受けるか。メニューを隠したとき（V4-2）にキーが動くか。Linux の機械で試していない

## 見つからなかったもの

- Tauri と wry のソースに、WebView2 の打鍵をアプリのメニューへ渡す処理が無い（V3-3）。
- 試作の打鍵は合成のもので、⌘, を `keystroke ","` で送ると、keydown の `code` が `NumpadComma` になった（`key code 43` では `Comma`）。合成の打鍵は、手元の入力の配列に左右される。キーの割り当ての確かめは、実機のキーボードでも行う必要がある。
