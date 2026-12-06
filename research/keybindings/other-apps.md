# 他の将棋・チェスの GUI が既定で割り当てるキーの事実（取得日 2026-12-06）

将棋とチェスの GUI が、棋譜の移動、盤の反転、検討、ファイル、コピーと貼り付け、設定、検索、終了、全画面に既定でどのキーを割り当てているか、利用者がキーを変えられるかを、ソースと公式の説明から集めた。相手は ShogiHome、En Croissant、lichess、ShogiGUI、将棋所の5つで、Kifu for Windows / Mac は公開ページだけを短く見た。方針と推奨は書かない。

等級の意味は `research/README.md` のとおり。ソースの [確定] は、その版のソースを読んで確かめたもので、**どのアプリも実行はしていない**。ソースを公開していない ShogiGUI、将棋所、Kifu は、公式の文面そのものを [確定] とした。文面やソースから推したことは [推定] とし、何から推したかを書いた。[判定不能] は探しても決着しなかったもので、探した場所と語を末尾の「見つからなかったもの」に書いた。

出典の書き方: GitHub のソースは「下の版の一覧で決めた短い名前@SHA の先頭8文字、パス、行番号（L）」で書く。行番号はその版のファイルの行。1つの出典の行で同じリポジトリが続くときは、名前を省く。ウェブのページは題と節の名前で書く。En Croissant（GPL-3.0）と lila（AGPL-3.0）のコードは逐語で載せず、パスと事実だけを書く。動作の名前（`NEW_TAB` など）とキーの文字列は、識別のために引く。キーはそれぞれのアプリの書き方のまま書き（`CmdOrCtrl`、`Mod`、`cmd` など）、どの OS で何になるかは各節の事実に書いた。

各相手の節の末尾に、横に並べて比べるための一覧を置く。1項目1行で、項目は次の16。前・次 / 最初・最後 / 分岐 / 盤の反転 / 検討（エンジンに読ませ続ける）の開始・終了 / ファイル（開く・保存・新規）/ コピー・貼り付け / 設定を開く / 検索 / 閉じる・終了 / 全画面 / 変えられるか / 衝突の扱い / 既定に戻す / 修飾キー（Cmd と Ctrl）/ ネイティブのメニュー。

## 版

ウェブのページの取得日はどれも 2026-12-06。

- ShogiHome、sunfish-shogi/shogihome、main の 1decfc57bd1643004cb1b28f96ffc9917f10d1c6（2026-12-05T10:02:15Z。package.json の version は 1.31.0-alpha.0）、MIT（LICENSE の表記は Copyright (c) 2022 Kubo Ryosuke）。Electron と Vue。短い名前は `shogihome`
- @github/hotkey、github/hotkey、タグ v3.1.4 の f26fabb7da87c8f7d9748e035c7b6c354580d564（2026-03-16T17:38:05Z）、MIT。ShogiHome の package-lock.json L2733-2736 が 3.1.4 を固定している。このタグの package.json の version 欄の値は 2.0.0。短い名前は `hotkey`
- Electron、electron/electron、タグ v45.5.0 の 432a0b266147fa71bca3bbc1300746c9ace2340b（2026-11-24T16:37:09Z）、MIT。ShogiHome の package-lock.json L8410-8412 が 45.5.0 を固定している。短い名前は `electron`
- ShogiHome の開発者の記事「ShogiHome のショートカットキーを使いこなす」（Kubo Ryosuke、2025年12月31日、https://note.com/ryosuke_kubo/n/nbaf3ac196991 ）。ShogiHome の GitHub Wiki の「使い方」（https://github.com/sunfish-shogi/shogihome/wiki/使い方 ）が、「画面の操作」の節からこの記事へリンクしている。どちらもライセンスは見ていない。出典では「記事」と書き、節の名前を添える
- En Croissant、franciscoBSalgueiro/en-croissant、master の b2d38a3bf466ab0ba2d7ce341276270a3d01e36f（2026-11-29T18:49:07Z。package.json の version は 0.16.1）、GPL-3.0。Tauri 2（@tauri-apps/api 2.12.4、src-tauri/Cargo.lock の tauri 2.12.4）と React。短い名前は `encroissant`
- En Croissant の公式ドキュメント、https://encroissant.org/docs/ とその下の7ページ（getting-started、guides の analyze-game・configure-engines・manage-repertoire、assets の databases・engines、reference の database-format）。ライセンスは見ていない
- react-hotkeys-hook、JohannesKlauss/react-hotkeys-hook、タグ v4.5.0 の f160608ad0478711d846a3c56d137a3d8d2b707c（2024-02-01T09:33:50Z）、MIT。En Croissant の pnpm-lock.yaml L3635 が 4.5.0 を固定している。短い名前は `rhh`
- Mantine、mantinedev/mantine、タグ 9.7.3 の 2d0a040f42011e791caf0bc56b9fbdd36ce55cef（2026-10-17T11:36:36Z）、MIT（packages/@mantine/hooks/package.json）。En Croissant の pnpm-lock.yaml L951 が @mantine/hooks 9.7.3 を固定している。短い名前は `mantine`
- jotai、pmndrs/jotai、タグ v2.18.1 が指すコミット 72bb4498654e7b9e438417d97400c74bbf21cfce（2026-03-09T14:29:57Z）、MIT。En Croissant の pnpm-lock.yaml L2956 が 2.18.1 を固定している。短い名前は `jotai`
- muda、tauri-apps/muda、タグ muda-v0.20.0 の 87a3560b386243b50812cf0fa2836f3d07062a57（2026-09-11T17:50:21Z）、Cargo.toml の表記は "Apache-2.0 OR MIT"。En Croissant の src-tauri/Cargo.lock L3913-3914 が 0.20.0 を固定し、L6458-6479 の tauri 2.12.4 の依存に muda がある。短い名前は `muda`
- lichess、lichess-org/lila、master の 2d17a3c311480ba8a37afbe0bbf488bc31563453（2026-12-05T19:54:52Z）、AGPL-3.0（COPYING.md は version 3 か、それ以降の版を選べると書く）。ui/site/src/mousetrap.ts は、Craig Campbell の Mousetrap（Apache-2.0）を元にしたと冒頭（L1-16）に書く。短い名前は `lila`
- ShogiGUI、https://shogigui.siganus.com/ のトップ（最新は ver 0.0.8.8、2026/7/1）、download.html（Last-Modified: Wed, 01 Jul 2026 05:10:03 GMT）、support.html、manuals/ の4ページ（ban_resize、consider_multi、graph、web_import）。Google Sites の ShogiGUI のサイト（https://sites.google.com/site/shogigui/ ）のマニュアルの33ページ（サイトのトップとマニュアルの目次を含む）。よくある質問の Internet Archive の写し（https://web.archive.org/web/20201021002009/https://sites.google.com/site/shogixyz/home/shogigui/shogigui-faq ）。ソースは公開されていない。著作権は作者。公式の文面は識別に要る範囲で短く引く（`research/other-guis/README.md` と同じ扱い）
- 将棋所、http://shogidokoro2.stars.ne.jp/ の15ページ。usage.html（Last-Modified: Sat, 14 Jun 2025 13:01:14 GMT）、download.html（Sat, 21 Jun 2025 12:41:41 GMT）、history.html、index.html、function.html、usi.html、enginecaution.html、translate.html、environment.html、why.html、mac/index.html、mac/diff.html（Thu, 27 Feb 2025 15:23:02 GMT）、mac/download.html、mac/launch.html、mac/shogidokoroview.html。画像は images/Toolbar.png と images/KifuBranch2.png だけを見た。ソースは公開されていない。著作権は作者で、サイトは商用目的の再配布を禁じている（`research/other-guis/README.md`）。公式の文面は識別に要る範囲で短く引く
- Kifu for Windows / Mac、http://kakinoki.o.oo7.jp/ のトップと、Kifuw.htm（Kifu for Windows V6.70）、Kifuw7.htm（Kifu for Windows V7.81）、KifuwInt.htm、kifuwqa.htm、kifu_mac.html（Kifu for Mac 試作版 V0.53）、KifuMac.htm（Kifu for Macintosh V2.20）の7ページ。ソースは公開されていない。ライセンスと著作権の表記は見ていない。文面は識別に要る範囲で短く引く

## 事実

### X1 ShogiHome

- X1-1 [確定] メニューバーは Electron の `Menu.buildFromTemplate` と `Menu.setApplicationMenu` で作る OS のメニューで、macOS では先頭にアプリ名のメニュー（about、区切り、quit）を足す。メニューのキーは `CmdOrCtrl` で書き、Electron の説明では macOS で Command、Windows と Linux で Control になる。明示のキーを持つ項目は35。うち6つは macOS だけで見える項目、3つは macOS 以外だけに付くキー、1つは OS でキーが違う（X1-3、X1-5、X1-7）。記事は、メニューバーで呼び出せる機能はメニューにショートカットキーが書かれていると書き、Mac では Ctrl を Cmd に読み替えるよう書く。
  - 出典: shogihome@1decfc57 src/background/window/menu.ts L758-772（項目のキーの行は X1-2〜X1-8）。electron@432a0b26 docs/tutorial/keyboard-shortcuts.md L60-79（Cross-platform modifiers）。記事「ショートカットキーを確認する方法」「Mac ユーザーの方へ」
- X1-2 [確定] ファイルのメニュー: 新規棋譜 (同じ初形) CmdOrCtrl+N、新規棋譜（平手初形）CmdOrCtrl+Shift+N、棋譜を開く CmdOrCtrl+O、棋譜を上書き保存 CmdOrCtrl+S、棋譜を名前を付けて保存 CmdOrCtrl+Shift+S、履歴 CmdOrCtrl+H、Webの棋譜を取得 CmdOrCtrl+Shift+O、局面図を出力 CmdOrCtrl+Shift+E。記事も同じキーを Ctrl で挙げる。
  - 出典: menu.ts L96-127。src/common/i18n/locales/ja.ts L10-16, L529, L536（項目名）。記事「棋譜ファイルの読み込み・保存」「各機能を呼び出す」
- X1-3 [確定] 編集のメニュー: 棋譜コピー(初手から) の KIF形式 に CmdOrCtrl+C、局面コピー の SFEN形式 に CmdOrCtrl+B、棋譜・局面貼り付け に CmdOrCtrl+V、現在の位置から棋譜を削除 に CmdOrCtrl+D。C と V は macOS では付けない。同一局面を検索 と 局面編集 にはキーが無い。macOS だけ、このメニューの末尾に OS の役割（role）の copy、paste、cut、undo、redo、selectAll を、CmdOrCtrl+C、V、X、Z、Shift+Z、A で置く。その前のコメントは、Mac ではこれらがメニューに無いと文字の編集のキーが効かないと書き、issue #694 を指す。
  - 出典: menu.ts L150-188, L219-240。ja.ts L35-48, L53, L236
- X1-4 [確定] ページ側にも同じキーがある。App.vue の隠しボタンが Mod+c（棋譜を KIF でコピー）、Mod+b（局面を SFEN でコピー）、Mod+v（貼り付けの窓を開く）を持つ。その上のコメントは、copy と paste のイベントを拾えない問題があるので隠しボタンで受けると書き、issue #1114 を指す。記事は、コピーは Ctrl+C、貼り付けは Ctrl+V で、コメントや棋譜情報の文字を編集している間は、その文字のコピーと貼り付けになると書く。
  - 出典: shogihome src/renderer/view/App.vue L97-103, L173-186。記事「コピー・貼り付け」
- X1-5 [確定] 対局 CmdOrCtrl+G、検討開始/終了 CmdOrCtrl+R、解析開始 は macOS で CmdOrCtrl+Y・ほかで CmdOrCtrl+A、詰み探索 CmdOrCtrl+M。CmdOrCtrl+R は1つのキーで、検討の実行中なら止め、止まっていれば検討の窓を開く。解析開始の前のコメントは「Mac では Cmd+A を全選択に使うので、ここに割り当てられない。文字の欄に焦点が無ければ、ページ側が Cmd+A を受けて解析の窓を出す。メニューに何も出ないと気づかれないので、Mac では Cmd+Y でも出す」という趣旨。記事は 対局 Ctrl+G、検討 Ctrl+R、解析 Ctrl+A、詰み探索 Ctrl+M と書く。
  - 出典: menu.ts L246, L262, L264-275, L285。src/renderer/ipc/setup.ts L282-288。記事「各機能を呼び出す」
- X1-6 [確定] 操作パネル（ControlPane.vue）のボタンも Mod+r（検討）、Mod+a（解析）、Mod+m（詰み探索）、Mod+d（指し手削除）、Mod+t（盤面反転）、Mod+.（エンジン設定）、Mod+,（アプリ設定）を持つ。検討終了のボタンにキーは無い。Mod+r のボタンは検討の実行中は v-show で隠れ、押したときの処理は X1-5 の CmdOrCtrl+R と同じく、実行中なら止め、止まっていれば窓を開く。
  - 出典: src/renderer/view/main/ControlPane.vue L9-26, L89, L117, L149, L162, L169, L177, L273-279
- X1-7 [確定] 表示のメニュー: 盤面反転 CmdOrCtrl+T、レイアウトマネージャー CmdOrCtrl+L、4つのレイアウト（標準、コンパクト、ポートレイト、ポートレイト（正方形マス））CmdOrCtrl+1〜4。全画面表示切り替え は、macOS では役割 togglefullscreen を置いてキーを書かない。ほかの OS では自前の項目に F11 を付け、初めて全画面にしたときに「全画面表示を終了するには F11 キーを押してください。」と出す。設定のメニュー: アプリ設定 CmdOrCtrl+,、エンジン設定 CmdOrCtrl+.。読み筋の窓（PVPreviewDialog.vue）と次の一手の窓（NextMoveQuizDialog.vue）にも Mod+t（反転）がある。記事は アプリ設定 Ctrl+,、エンジン設定 Ctrl+.、レイアウトマネージャー Ctrl+L と書く。
  - 出典: menu.ts L327-333, L355-376, L383-400, L435-436。ja.ts L57, L259, L262, L274-276, L350-351, L1012-1014。src/renderer/view/dialog/PVPreviewDialog.vue L31、NextMoveQuizDialog.vue L54。記事「各機能を呼び出す」「設定画面を開く」
- X1-8 [確定] Electron 45.5.0 の役割の既定のキーは、close が CommandOrControl+W、quit が Windows で無し・ほかで CommandOrControl+Q、togglefullscreen が macOS で Control+Command+F・ほかで F11。役割の項目にキーを書かなければ、この既定が付く。ShogiHome はファイルのメニューの末尾に、macOS では close（閉じる）、ほかの OS では quit（終了）を置き、macOS のアプリ名のメニューにも quit を置く。
  - 出典: electron@432a0b26 shell/browser/api/electron_api_menu_roles.cc L55-56, L71, L90-91、shell/browser/api/electron_api_menu_item.cc L331-334、docs/tutorial/menus.md L118-119。shogihome menu.ts L147, L758-763。ja.ts L20-21
- X1-9 [確定] 棋譜の移動のキーはページ側だけにあり、メニューには無い。設定値 vertical（既定）は ↑ 一手前、↓ 一手後、← 開始局面、→ 最終局面。horizontal は ← 一手前、→ 一手後、↑ 開始局面、↓ 最終局面。キーは棋譜の欄の4つのボタンに `data-hotkey` で付く。同じ4つのキーは消費時間のグラフの窓と読み筋の窓にもある。記事は ↑ 一手前、↓ 一手後、← 開始局面、→ 最終局面と書く。
  - 出典: shogihome src/renderer/view/primitive/board/shortcut.ts L8-24、src/common/settings/app.ts L143-146, L228-229, L413、src/renderer/view/primitive/RecordView.vue L3-15、src/renderer/view/main/RecordPane.vue L17、src/renderer/view/dialog/ElapsedTimeChartDialog.vue L26-36、PVPreviewDialog.vue L39-50。記事「指し手の「進む」「戻る」操作」
- X1-10 [確定] 分岐はキーで選べない。棋譜の欄の分岐の行はクリックで選び（設定の branchListMode により、その分岐へ1手進むか、その分岐に切り替える）、分岐の並べ替えのボタンにもキーは無い。RecordView.vue の `data-hotkey` は X1-9 の4つだけ。
  - 出典: RecordView.vue L78-85, L112-116, L312-320。RecordPane.vue L129-132
- X1-11 [確定] 変えられるのは棋譜の移動の組み合わせだけで、アプリ設定の「操作」タブの「棋譜」の行で「↑/↓キーで1手移動」と「←/→キーで1手移動」の2つから選ぶ。設定の型にキーの割り当ての欄はこれ以外に無い。設定は userData の app_setting.json に保存する。設定の窓に既定へ戻すボタンは無い。記事は「上下と左右の組み合わせはアプリ設定で変更可能」と書く。
  - 出典: src/renderer/view/dialog/AppSettingsDialog.vue L371-372, L407-418, L901。ja.ts L353-355, L632。app.ts L143, L228-229, L413。src/background/settings.ts L74, L197。記事「指し手の「進む」「戻る」操作」。探した語は「見つからなかったもの」
- X1-12 [確定] ページ側のキーは @github/hotkey 3.1.4 が受ける。Mod は navigator.platform が Mac、iPod、iPhone、iPad に合えば Meta、ほかは Control になる。焦点が入力欄（textarea、select、contentEditable、submit・reset・checkbox・radio・file 以外の input）にあるときは、data-hotkey-scope でその欄を指した要素しか発火しない（ShogiHome の src/renderer に data-hotkey-scope は無い）。同じキーの要素が複数あると、後に登録した要素が発火する。ShogiHome は窓（ダイアログ）を開くとメイン画面のキーを外し、閉じると戻す。
  - 出典: hotkey@f26fabb7 src/hotkey.ts L89-96、src/index.ts L22-29, L41-59, L65-72、src/utils.ts L4-33、src/radix-trie.ts L19-20、README.md L108。shogihome src/renderer/devices/hotkey.ts L41-77
- X1-13 [確定] 窓の OK は Enter、キャンセルと閉じるは Escape。src/renderer の .vue 90個のうち、`data-hotkey="Escape"` は42個、`data-hotkey="Enter"` は21個。モーダルな窓は keydown の Escape でもキャンセルする。局面編集の窓は Mod+z（元に戻す）、Mod+y（やり直す）、Mod+t（手番）、Mod+c と Mod+b（SFEN のコピー）、Mod+v（貼り付け）を持つ。記事は OK を Enter、キャンセルを Esc とし、文字の入力中は Enter が効かないと書く。
  - 出典: src/renderer/helpers/dialog.ts L7-13。src/renderer/view/dialog/PositionEditingDialog.vue L77-122。記事「ダイアログの操作」

#### X1 の項目ごとの一覧

- 前・次: [確定] ↑ 一手前、↓ 一手後（既定）。設定で ← / → にもできる。X1-9、X1-11
- 最初・最後: [確定] ← 開始局面、→ 最終局面（既定）。設定のもう一方では ↑ / ↓。X1-9
- 分岐: [確定] キーは無く、クリックで選ぶ。X1-10
- 盤の反転: [確定] CmdOrCtrl+T（メニュー）と Mod+t（操作パネル、読み筋の窓、次の一手の窓）。X1-6、X1-7
- 検討の開始・終了: [確定] CmdOrCtrl+R の1つで、開始の窓と停止を切り替える。X1-5、X1-6
- ファイル: [確定] 開く CmdOrCtrl+O、上書き保存 CmdOrCtrl+S、名前を付けて保存 CmdOrCtrl+Shift+S、新規 CmdOrCtrl+N と CmdOrCtrl+Shift+N。X1-2
- コピー・貼り付け: [確定] 棋譜の KIF のコピー（Ctrl+C）と貼り付け（Ctrl+V）は、メニューでは macOS 以外だけに付き、ページ側の Mod+c と Mod+v はどの OS にもある。局面の SFEN のコピーは CmdOrCtrl+B。X1-3、X1-4
- 設定を開く: [確定] アプリ設定 CmdOrCtrl+,、エンジン設定 CmdOrCtrl+.。X1-7
- 検索: [確定] 同一局面を検索 はメニューだけで、キーは無い。X1-3
- 閉じる・終了: [確定] macOS は 閉じる が Cmd+W、アプリ名のメニューの quit が Cmd+Q。Windows は 終了 にキーが無く、Linux は Ctrl+Q（Electron の役割の既定）。窓は Escape で閉じる。X1-8、X1-13
- 全画面: [確定] macOS は Control+Command+F（役割の既定）、ほかは F11。X1-7、X1-8
- 変えられるか: [確定] 棋譜の移動の組み合わせを2つから選ぶだけ（決まった組から選ぶ形）。X1-11
- 衝突の扱い: [確定] 任意のキーを入れる欄が無い。動いているときに同じキーの要素が複数あれば、後に登録した要素が発火する。X1-11、X1-12
- 既定に戻す: [確定] 設定の窓に戻すボタンは無い。X1-11
- 修飾キー: [確定] メニューは CmdOrCtrl、ページ側は Mod（navigator.platform が Mac なら Meta）。macOS だけ違うのは、棋譜のコピーと貼り付けをメニューに置かない、解析開始が Cmd+Y、全画面が Control+Command+F、ファイルのメニューの末尾が 閉じる。X1-1、X1-3、X1-5、X1-8、X1-12
- ネイティブのメニュー: [確定] ある。X1-1

### X2 En Croissant

- X2-1 [確定] キーの割り当ては1つの表に39の動作として持ち、動作ごとに名前とキーの文字列がある。7つの動作（NEW_TAB、CLOSE_TAB、OPEN_FILE、SAVE_FILE、COPY_PGN、TOGGLE_SIDEBAR、TOGGLE_TAB_BAR）の修飾キーは、OS が macOS なら "cmd"、ほかなら "ctrl" の文字列になる。残りの修飾キーは、OS によらず "ctrl" か "shift" と書いてある。
  - 出典: encroissant@b2d38a3b src/state/keybinds.ts L5, L14-60
- X2-2 [確定] 棋譜の移動の既定: → で次の手、← で前の手、↑ で今いる変化の始まり、↓ で今いる変化の終わり（最初の子をたどる）、Shift+↑ で棋譜の始め、Shift+↓ で本譜の終わり（根から最初の子をたどる）、c / x で同じ親の次 / 前の変化（端では反対の端へ回る。今の手に兄弟が無く、その手の次が2つ以上に分かれているときは、変化を回さず、分かれ目の最初の子へ1手進む）、Shift+→ / Shift+← で次 / 前の分かれ目、Delete で手を消す。Shift+↓ の文字列は "shift+down" で、react-hotkeys-hook はキーの名前から "arrow" を除いて比べる。
  - 出典: keybinds.ts L22-35。src/components/common/MoveControls.tsx L30-41。src/state/store/tree.ts L240-364（c / x の例外は L303-306）。rhh@f160608a src/parseHotkeys.ts L27-32
- X2-3 [確定] ほかの既定（「cmd/ctrl」は X2-1 の、OS で替わる修飾キー）: 新しいタブ cmd/ctrl+T、タブを閉じる cmd/ctrl+W、ファイルを開く cmd/ctrl+O、保存 cmd/ctrl+S、PGN のコピー cmd/ctrl+K、盤の向きを替える F、盤上の図形を消す Ctrl+L、タブを順に移る Ctrl+Tab と Ctrl+Shift+Tab、評価値のバーと矢印の表示 Z、パネルのタブ（練習、解析、データベース、注釈、情報）P / A / B / D / I、指し手の記号 1〜6、すべてのエンジンの入り切り Ctrl+A、手順の表示のぼかし（Toggle blur）Ctrl+B、対局の報告を作る F12、前 / 次の対局 PageUp / PageDown、サイドバー cmd/ctrl+Shift+B、タブバー cmd/ctrl+Shift+T。新規ファイル、貼り付け、設定、全画面の動作は表に無い。
  - 出典: keybinds.ts L15-21, L36-59。src/translation/en-US.json L615-653（動作の名前）。手順の表示のぼかしは src/components/common/GameNotation.tsx L87, L106-110
- X2-4 [確定] 表の外にも固定のキーがある。ファイルの画面と設定の画面の Mod+F（検索欄に焦点）、ファイルの画面の Delete（消す確認の窓を出す）、タブの F2（名前の変更）、Alt+1〜9 と Ctrl+1〜9（タブを選ぶ。9 は最後のタブ）、練習の 1〜4 と Space。公式のドキュメントでキーに触れるのは、Manage Repertoire の Train mode の「1〜4 のキーで思い出しやすさを付けられる」の1か所だけ。
  - 出典: src/components/files/FilesPage.tsx L96-106、src/components/settings/SettingsPage.tsx L715、src/components/tabs/BoardTab.tsx L46-53、src/components/tabs/BoardsPage.tsx L172-194、src/components/panels/practice/PracticePanel.tsx L284-298。ドキュメント「Manage Repertoire」の「Train mode」
- X2-5 [確定] メニューは Tauri の MenuItem で作り、表のキーの文字列をそのまま accelerator に渡す。macOS ではアプリのメニュー（Settings... に "cmd+,"、定義済みの Hide と Quit）と、編集のメニュー（定義済みの Undo、Redo、Copy、Cut、Paste、Select All）を足す。File は New Tab（NEW_TAB のキー）、Open File（OPEN_FILE のキー）と、macOS 以外だけの Exit（キー無し）。View は Toggle Sidebar と Toggle Tab Bar（表のキー）、Reload（"Ctrl+R"）、Toggle Fullscreen（macOS は "Ctrl+Cmd+F"、ほかは "F11"）。muda の定義済みの項目の既定のキーでは、macOS の Quit が CmdOrCtrl+Q、Hide が CmdOrCtrl+H。macOS 以外では、設定の画面へはサイドバーのリンクで移る。
  - 出典: src/routes/__root.tsx L48-87, L192-254, L258-318。src/components/Sidebar.tsx L68。muda@87a3560b src/items/predefined.rs L617-669、src/platform_impl/mod.rs L127
- X2-6 [確定] Windows と Linux には Title Bar の設定（Native / Custom、既定は Custom）がある。Custom のときは空のメニューを OS に渡し、窓の枠を消して、自前の上端のバー（TopBar）にメニューを描く。TopBar はキーの文字列を項目の右に出すだけで、キーを登録しない。macOS と Native のときは X2-5 のメニューを OS に渡す。
  - 出典: __root.tsx L375-387。src/state/atoms.ts L250。SettingsPage.tsx L475-501。src/components/TopBar.tsx L145-147
- X2-7 [推定] Windows と Linux の既定（Custom）では、メニューだけにあるキー（Reload の Ctrl+R、全画面の F11）は効かない。根拠: X2-6 のとおり OS のメニューが空になり、TopBar はキーを登録しない。全画面と再読み込みの処理をキーに結ぶのは __root.tsx のメニューの定義だけ（探し方は「見つからなかったもの」）。実行はしていない。
  - 出典: __root.tsx L154-158, L305-318, L375-387
- X2-8 [確定] ページ側のキーは2つの部品集で受ける。react-hotkeys-hook 4.5.0（__root.tsx、MoveControls.tsx、Board.tsx、GameNotation.tsx、InfoPanel.tsx、PracticePanel.tsx）と、Mantine 9.7.3 の useHotkeys（BoardAnalysis.tsx、BoardsPage.tsx、FilesPage.tsx、BoardTab.tsx、SettingsPage.tsx）。どちらも修飾キーの語として shift、alt、meta、mod、ctrl だけを読み、mod は Meta と Control のどちらが押されていても合う。どちらも、焦点が input、textarea、select にあるときは発火しない（Mantine は既定の引数で）。Tauri のメニューのキーを読む muda は、CMD、COMMAND、SUPER、META を Meta と読み、CmdOrCtrl を macOS で Meta、ほかで Control と読む。
  - 出典: 各ファイルの import の行（__root.tsx L16、BoardAnalysis.tsx L2 など）。rhh src/parseHotkeys.ts L3, L42-63、src/useHotkeys.ts L63, L81、src/validators.ts L19-21, L75-88。mantine@2d0a040f packages/@mantine/hooks/src/use-hotkeys/parse-hotkey.ts L44-87、use-hotkeys.ts L25-28。muda src/accelerator/mod.rs L248-256
- X2-9 [推定] macOS では、"cmd" を含む割り当てのうちメニューを通らないもの（保存の cmd+s、PGN のコピーの cmd+k）は、Command を押しても働かない。根拠: X2-8 の2つの部品集は "cmd" を修飾キーと見なさず、キーの名前の1つとして扱う。Command を押すと metaKey が真になり、meta を求めない割り当てとは合わないと判定する（react-hotkeys-hook は「meta が要らないのに metaKey が真」で、Mantine は「meta と metaKey が違う」で不一致）。メニューにもある4つ（New Tab、Open File、Toggle Sidebar、Toggle Tab Bar）は、muda が CMD を Meta と読むのでメニューから働く。タブを閉じる cmd+w には、macOS だけの別の処理（Command と W の keydown を窓で先に受けてタブを閉じる）がある。実行はしていない。
  - 出典: rhh src/parseHotkeys.ts L42-63、src/validators.ts L54-88。mantine parse-hotkey.ts L44-87。encroissant src/components/boards/BoardAnalysis.tsx L144-147、src/components/common/GameNotation.tsx L88、src/components/tabs/BoardsPage.tsx L147-161、__root.tsx L172-175, L258-304
- X2-10 [確定] 設定の画面の Keybinds タブに、全39動作の表（説明とキー）がある。キーの表示を押すと記録が始まり、押したキーを event.code から名前にして集め、"+" でつないで出す。赤の × で取り消し、緑の ✓（空のときは押せない）でその動作のキーをそのまま置き換える。表示は、macOS では meta と cmd を ⌘、ctrl を ⌃、shift を ⇧、alt を ⌥ にし、ほかの OS では meta を ctrl にする。ほかの動作と同じキーかを確かめる処理は無く、動作ごとに既定へ戻すボタンも無い。
  - 出典: SettingsPage.tsx L961-998。src/components/settings/KeybindInput.tsx L24-41, L43-61, L77-125。rhh src/useRecordHotkeys.ts L8-24。en-US.json L614, L654-655。探した語は「見つからなかったもの」
- X2-11 [確定] 割り当ては localStorage の "keybinds" に JSON で保存する。読むときは、保存に無い動作を既定で補う。保存するときは、各キーの文字列の最初の "meta" を OS に応じた "cmd" か "ctrl" に置き換える（記録では Command のキーが "meta" になる）。Keybinds の見出しの横の再読み込みのアイコン（ツールチップは「Reset」）は、確認の窓を出さずに jotai の RESET を渡し、表を初期値に戻して保存を消す。Help のメニューの「Clear saved data」は、確認の窓の後で localStorage と sessionStorage を全部消して再読み込みする。
  - 出典: keybinds.ts L62-90。rhh src/parseHotkeys.ts L19-22。SettingsPage.tsx L966-970。jotai@72bb4498 src/vanilla/utils/atomWithStorage.ts L253-256。__root.tsx L329-343（消すのは L337-338）。en-US.json L212, L486（メニューの表示名）

#### X2 の項目ごとの一覧

- 前・次: [確定] ← 前の手、→ 次の手。X2-2
- 最初・最後: [確定] Shift+↑ 棋譜の始め、Shift+↓ 本譜の終わり。↑ / ↓ は今いる変化の始まり・終わり。X2-2
- 分岐: [確定] c / x で同じ親の変化を切り替え、Shift+→ / Shift+← で次 / 前の分かれ目。X2-2
- 盤の反転: [確定] F。X2-3
- 検討の開始・終了: [確定] Ctrl+A（すべてのエンジンの入り切り。文字列は OS によらず "ctrl+a"）。X2-1、X2-3
- ファイル: [確定] 開く cmd/ctrl+O、保存 cmd/ctrl+S。新規ファイルの動作は無く、新しいタブが cmd/ctrl+T。X2-3。macOS の保存は働かないと推定（X2-9）
- コピー・貼り付け: [確定] PGN のコピー cmd/ctrl+K。貼り付けの動作は無い。X2-3。macOS の PGN のコピーは働かないと推定（X2-9）
- 設定を開く: [確定] macOS はアプリのメニューの Settings...（cmd+,）。ほかの OS にキーは無い。X2-3、X2-5
- 検索: [確定] Mod+F（ファイルの画面と設定の画面の検索欄）。X2-4
- 閉じる・終了: [確定] タブを閉じる cmd/ctrl+W。終了は macOS が定義済みの Quit（muda の既定で CmdOrCtrl+Q）、ほかは File の Exit でキー無し。X2-3、X2-5
- 全画面: [確定] macOS は Ctrl+Cmd+F、ほかは F11（どちらもメニュー）。X2-5。Windows と Linux の既定の Custom では効かないと推定（X2-7）
- 変えられるか: [確定] 設定の画面で39動作のどれでも、押したキーを記録して自由に変えられる。X2-10
- 衝突の扱い: [確定] 確かめない。X2-10
- 既定に戻す: [確定] 全体を一度に戻すアイコンだけで、確認の窓は出ない。動作ごとには戻せない。X2-10、X2-11
- 修飾キー: [確定] 表の7動作は macOS で "cmd"、ほかで "ctrl"。残りは OS によらず "ctrl" などのまま。X2-1。macOS ではページ側の "cmd" が働かないと推定（X2-9）
- ネイティブのメニュー: [確定] macOS はある。Windows と Linux は既定（Custom）で自前のバー、Native を選ぶと OS のメニュー。X2-5、X2-6

### X3 lichess

- X3-1 [確定] 解析ボードのキーは、lila が Mousetrap を元に書いた部品に登録する。移動: ← または k で前の手、→ または j で次の手、↑・0・Home で最初、↓・$・End で本譜の最後。ただし ↑ と ↓ は、今の局面の次の手が2つ以上あって変化の選択欄が出ているときは、その選択を前 / 次へ回し、最初・最後へは行かない。→ は選択欄が出ていれば、選んだ変化へ進む。
  - 出典: lila@2d17a3c3 ui/analyse/src/keyboard.ts L14-36、ui/analyse/src/fork.ts L23-25, L38-43, L62-73、ui/analyse/src/navigate.ts L9-20、ui/site/src/mousetrap.ts L2（Mousetrap を元にしたこと）、ui/lib/src/analysis/session.ts L32（本譜の手の並び）
- X3-2 [確定] 分岐: Shift+← または Shift+k で前の分かれ目へ、Shift+→ または Shift+j で次の分かれ目へ、Shift+↑ / Shift+↓ で前 / 次の線へ。Shift だけを押して離すと変化の選択を次へ回し、Ctrl だけを押して離すと今の変化の表示を開閉する。この2つは、モーダルな窓が開いているときは何もしない。
  - 出典: keyboard.ts L73-89, L112-134。navigate.ts L22-42
- X3-3 [確定] ほかの解析のキー: f で盤の反転、l でブラウザ内のエンジンの入り切り、Space はエンジンが動いていれば最善手を指し、止まっていれば動かす。x で脅威の表示、z で解析の表示、a で最善手の矢印、v で変化の矢印、e で序盤・終盤の探索（explorer）、b で盤面編集の画面へ移る、h でメニュー、? でキーの一覧、Shift+Space で探索の最初の手を指す、Shift+c でコメントの表示、Shift+i で手順を行内に並べる表示。
  - 出典: keyboard.ts L37-72, L91-97。translation/source/site.xml L164, L1030, L1032
- X3-4 [確定] 勉強（study）では、ほかに d（コメント）、g（記号）、n / p（次 / 前の章）、1〜8・Shift+1〜8・Ctrl+Shift+1〜8（記号）、mod+z（矢印の変更を戻す）、Shift+s（検索を開く）、Shift+h（勉強の編集）、Shift+e（章の編集）、Shift+n（章の追加）。サイト全体では、上端のバーが / でコマンドの入力、s で検索欄に焦点を登録する。コマンドの説明の窓は、全体のキーとして s（利用者の検索）、/（コマンド）、c（チャットの入力に焦点）、esc（窓を閉じる）を挙げる。
  - 出典: ui/analyse/src/study/studyKeyboard.ts L5-40。ui/site/src/topBar.ts L193-202。ui/site/src/clinput.ts L124-128
- X3-5 [確定] キーの一覧は ? で開く窓（/analysis/help）にあり、URL の末尾が #keyboard のときも開く。解析の設定の窓も一部のキー（f、l、z、Shift+i、a、v）を表示し、More のボタンで一覧を開く。設定の窓は h のメニューの Settings のボタンから開き、設定を開くキーは無い。一覧の末尾のマウスの説明は、盤の上でスクロールすると手を進め戻しできると書く。
  - 出典: conf/routes L224、app/controllers/UserAnalysis.scala L208-210、modules/web/src/main/ui/help.scala L78-158、ui/analyse/src/view/settingsView.ts L24-57, L97-128, L248-261、ui/analyse/src/view/actionMenu.ts L176-182、keyboard.ts L15, L100-110、translation/source/site.xml L799
- X3-6 [確定] mod は navigator.platform が Mac、iPod、iPhone、iPad に合えば meta、ほかは ctrl になる（command も meta の別名）。解析と勉強の登録で mod を使うのは勉強の mod+z だけで、キーの一覧はこれを ctrl と z で表示する。同じキーに複数の登録を重ねられ、押すと全部が呼ばれる。モーダルな窓が開いているときは何もしない。焦点が INPUT、SELECT、OPTION、TEXTAREA、contentEditable、trap-bypass 属性の要素にあるときは、esc 以外は動かない。
  - 出典: ui/site/src/mousetrap.ts L73-80, L145-163, L171-186。studyKeyboard.ts L23。help.scala L134
- X3-7 [確定] キーを変える設定は無い。利用者の設定（Pref）でキーボードに関わる項目は「Input moves with the keyboard」（keyboardMove、既定は NO）の1つだけ。
  - 出典: modules/pref/src/main/Pref.scala L38, L102, L248, L487、modules/pref/src/main/PrefForm.scala L42、modules/pref/src/main/ui/AccountPref.scala L169-171、translation/source/preferences.xml L52。探した語は「見つからなかったもの」
- X3-8 [確定] 解析と勉強の登録（keyboard.ts、studyKeyboard.ts）とキーの一覧の表に、開く、保存、新規、コピー、貼り付け、全画面、閉じるの割り当ては無い。lila はウェブのサーバーで、画面はブラウザで動く TypeScript で書かれている。
  - 出典: keyboard.ts L14-98、studyKeyboard.ts L5-40、help.scala L78-158、README.md L20, L42

#### X3 の項目ごとの一覧

- 前・次: [確定] ← / →（k / j も）。X3-1
- 最初・最後: [確定] ↑ / ↓（0 / $、Home / End も）。変化の選択欄が出ているときの ↑ / ↓ は選択を回す。X3-1
- 分岐: [確定] Shift+← / Shift+→ で分かれ目へ、Shift だけで選択を回す、→ で選んだ変化へ。X3-1、X3-2
- 盤の反転: [確定] f。X3-3
- 検討の開始・終了: [確定] l で入り切り。Space は止まっていれば動かす。X3-3
- ファイル: [確定] 割り当て無し。X3-8
- コピー・貼り付け: [確定] 割り当て無し。X3-8
- 設定を開く: [確定] キーは無く、h のメニューから開く。X3-5
- 検索: [確定] s（上端の利用者の検索）。勉強では Shift+s。X3-4
- 閉じる・終了: [確定] Esc で窓を閉じる。ほかは無し。X3-4、X3-8
- 全画面: [確定] 割り当て無し。X3-8
- 変えられるか: [確定] 変えられない。X3-7
- 衝突の扱い: [確定] 利用者が変えないので該当しない。部品は同じキーの登録を全部呼ぶ。X3-6、X3-7
- 既定に戻す: [確定] 該当しない。X3-7
- 修飾キー: [確定] mod は Mac で meta。使うのは勉強の mod+z だけで、ほかは Shift と Ctrl を OS によらず使う。X3-4、X3-6
- ネイティブのメニュー: [確定] 該当しない（ウェブのサイト）。X3-8

### X4 ShogiGUI

- X4-1 [確定] トップの最新は ver 0.0.8.8（2026/7/1）。トップは「Windowsで動作する」GUI と書き、必要環境は 0.0.8.x 以降で .NET framework 4.8.1、「MonoをインストールしたLinuxでも動作します」と書く。よくある質問（2020-10-21 の写し）は、Mac への移植の要望に「Macを所有していなので移植する予定はありません」と答え、Mac の購入予定も2014年9月の時点で無いと書く。
  - 出典: https://shogigui.siganus.com/ のトップ「はじめに」「必要環境」と版の一覧。よくある質問の「Macに移植して欲しいんだけど」
- X4-2 [確定] マニュアルの「メニュー」のページは、ファイル（新規、開く、上書き保存、名前をつけて保存、画像の保存2つ、終了）、編集（元に戻す、やり直す、入力取り消し、パス、棋譜コピー、棋譜貼り付け、局面コピー、画像と URL のコピーなど）、表示（盤面の回転ほか）、対局（対局、検討、投了、中断、棋譜解析）、定跡、局面編集、ツール（エンジン設定、対局設定、検討設定、ヒント設定、詰み探索設定、オプション、棋譜自動保存フォルダを開く）、ヘルプの項目と説明を表で並べる。表にキーの列は無く、ページに画像は無い。「ユーザーインターフェース」の各部の名称は、メニュー、ツールバー、将棋盤、棋譜タブ、定跡タブ、コントロールパネル、評価値グラフ、情報ウインドウ、ステータスバーを挙げる。
  - 出典: Google Sites のマニュアル「メニュー」のファイルメニュー〜ヘルプメニューの節、「ユーザーインターフェース」の「各部の名称」
- X4-3 [確定] 局面の移動の説明はマウスとボタンだけ。盤の上でマウスのホイールを回すと1手送り・1手戻し、棋譜タブの行のクリックで移動、コントロールパネルのボタンで1手進める・戻すなど。分岐は、分岐の1手前で分岐リストから選ぶか、棋譜タブで分岐のある指し手を右クリックしてメニューを出す。ツリーダイアグラムからも移動できる。検討は対局メニューの「検討」で検討の窓を開き、「中断」で止める。
  - 出典: マニュアル「棋譜ファイルを再生、編集」の「マウスのホイールを使う」「分岐のある棋譜の再生」、「ユーザーインターフェース」の「棋譜タブ」「コントロールパネル」、「棋譜タブ」、「メニュー」の対局メニュー
- X4-4 [確定] 更新履歴でキーが出るのは次の4か所。ver 0.0.8.3（2024/2/5）「検討モード alt + テンキー1,2,3でランクに応じた手を指す」、ver 0.0.8.0（2023/3/11）「将棋盤の画像コピーにショートカットを割り当てる(Ctrl+Shift+C)」、ver 0.0.7.17（2020/4/8）「ダイアログをESCで閉じる」、ver 0.0.6.13（2018/5/31）「MPV時Ctrl+Mでランク１(最善手)を指すように修正」。ほかに ver 0.0.8.1（2023/4/28）に「棋譜と定跡のコメント検索に対応」があり、キーの記載は無い。
  - 出典: https://shogigui.siganus.com/download.html の「更新履歴」の各版
- X4-5 [確定] マニュアルの33ページ（本文と埋め込みの表）、新しいサイトの使い方の4ページ、トップ、ダウンロード、サポート、よくある質問の写しに、キーの割り当てを変える説明は無く、キーボードのキーの記載は X4-4 のものだけ。オプションの設定の窓（一般、デザイン、サウンドのタブ）の項目にもキーは無い。
  - 出典: 各ページ。マニュアル「リファレンス」の「ツールメニュー オプション」。探した語は「見つからなかったもの」

#### X4 の項目ごとの一覧

以下の [判定不能] は、X4-5 の範囲を「見つからなかったもの」の語で探して、記載が見つからなかったもの。

- 前・次: [判定不能] キーの記載が無い。ホイール、クリック、ボタンでの操作は X4-3
- 最初・最後: [判定不能] キーの記載が無い
- 分岐: [判定不能] キーの記載が無い。分岐リストと右クリックのメニューは X4-3
- 盤の反転: [判定不能] キーの記載が無い。表示のメニューの「盤面の回転」は X4-2
- 検討の開始・終了: [判定不能] キーの記載が無い。対局のメニューの「検討」と「中断」は X4-2、X4-3。検討モードの Alt+テンキー1〜3 は手を指すキー（X4-4）
- ファイル: [判定不能] キーの記載が無い。ファイルのメニューの項目は X4-2
- コピー・貼り付け: [確定] 将棋盤の画像のコピーが Ctrl+Shift+C（X4-4）。棋譜コピー、棋譜貼り付け、局面コピーのキーは [判定不能]
- 設定を開く: [判定不能] キーの記載が無い。ツールのメニューの「オプション」は X4-2
- 検索: [判定不能] キーの記載が無い。コメント検索の機能は X4-4
- 閉じる・終了: [確定] ダイアログを Esc で閉じる（X4-4）。アプリの終了のキーは [判定不能]
- 全画面: [判定不能] 記載が無い
- 変えられるか: [判定不能] 変える説明が無く、オプションの窓の項目にも無い（X4-5）。実機は見ていない
- 衝突の扱い: [判定不能] 記載が無い
- 既定に戻す: [判定不能] 記載が無い
- 修飾キー: [確定] Windows と Mono の Linux で動くと書き、Mac は移植の予定が無いと書く。X4-1
- ネイティブのメニュー: [確定] メニューがある。X4-2。OS の部品で描いているかは見ていない

### X5 将棋所

- X5-1 [確定] 更新履歴の最新は将棋所Mac 2.7.1（2026/02/07）、Windows 版は将棋所5.7.0（2025/06/14）。Mac 版の使い方は Windows 版とほとんど同じなので、Windows 版の「将棋所の使い方」を見るよう書く。
  - 出典: history.html の 2026/02/07 と 2025/06/14。mac/diff.html「将棋所Macの使い方」
- X5-2 [確定] Windows 版のキーの記載: 棋譜コピー Ctrl+C と局面コピー Ctrl+K（表示設定の「標準の棋譜形式」の説明の中）。棋譜の貼り付け Ctrl+V（コメント欄で Ctrl+V を押すと棋譜の貼り付けになり、コメントの文字の貼り付けにはならないので、右クリックのメニューを使うよう書く）。棋譜を上書き保存 Ctrl+S（1.8.3 で追加。同じ版で「棋譜を開く」「棋譜コピー」「局面コピー」「棋譜・局面貼り付け」にアクセスキーを追加）。
  - 出典: usage.html「表示設定ダイアログ」、「メインウィンドウ」の「●指し手リストとコメント」。download.html の 2008/07/26 将棋所1.8.3
- X5-3 [確定] Mac 版の違い: Command+C と Command+V は文字の入力欄のコピーと貼り付けに使うので、棋譜コピーは Shift+Command+C、棋譜の貼り付けは Shift+Command+V に割り当てる。
  - 出典: mac/diff.html「編集メニューの内容」
- X5-4 [確定] 検討は「対局」メニューの「検討...」で窓を開いて始める。5.2.0（2022/11/19）からは Space でも始められ、検討中は Space で中断と再開を切り替え、Esc（または「終」のボタン）で検討モードを終えてエンジンも終える。Mac 版も 2.2.0（2022/11/19）で同じ変更を入れた。
  - 出典: usage.html「検討」。download.html の 2022/11/19 将棋所5.2.0。mac/download.html の 2022/11/19 将棋所Mac 2.2.0
- X5-5 [確定] 局面の移動と分岐の説明はマウスとボタンだけ。指し手リストのクリック、ツールバーの表示盤面変更のボタン、2.7.0（2012/12/08）からはマウスホイールのスクロールで現在局面を変えられる。分岐は "+" か "*" の付いた手を右クリックして、メニューから選ぶ。ツールバーと分岐のメニューの画像（Toolbar.png、KifuBranch2.png）にもキーの表示は無い。
  - 出典: usage.html「検討」「棋譜の分岐」「ツールバーのボタン操作」。download.html の 2012/12/08 将棋所2.7.0
- X5-6 [確定] メニューは「ファイル」（棋譜を開く...、棋譜を上書き保存、棋譜に名前を付けて保存...）、「編集」（棋譜コピー、局面コピー、棋譜・局面貼り付け）、「対局」（検討...）、「局面編集」、「表示」（設定... で表示設定の窓）がある。局面編集では、駒を動かしている間の Shift で先後、Ctrl で成・不成を反転し（押している間だけ）、Shift を押しながら持ち駒をクリックすると同じ種類を全部持つ。
  - 出典: usage.html「棋譜の読み込み、保存」「棋譜や局面のコピー、ペースト」「検討」「局面編集」「表示設定ダイアログ」
- X5-7 [確定] 公式のページ15枚に、キーの割り当てを変える説明と、盤の反転、全画面、検索、新規、終了のキーの記載は無い。表示設定の窓の項目にもキーは無い。
  - 出典: 各ページ。usage.html「表示設定ダイアログ」。探した語は「見つからなかったもの」

#### X5 の項目ごとの一覧

以下の [判定不能] は、X5-7 の範囲を「見つからなかったもの」の語で探して、記載が見つからなかったもの。

- 前・次: [判定不能] キーの記載が無い。クリック、ボタン、ホイールでの操作は X5-5
- 最初・最後: [判定不能] キーの記載が無い。ボタンは X5-5
- 分岐: [判定不能] キーの記載が無い。右クリックのメニューは X5-5
- 盤の反転: [判定不能] 記載が無い
- 検討の開始・終了: [確定] Space で開始、中断、再開。Esc で検討モードを終える。X5-4
- ファイル: [確定] 上書き保存 Ctrl+S。棋譜を開く はアクセスキーがあるとだけ書く。X5-2。ほかのキーは [判定不能]
- コピー・貼り付け: [確定] Windows は棋譜コピー Ctrl+C、局面コピー Ctrl+K、棋譜の貼り付け Ctrl+V。Mac は Shift+Command+C と Shift+Command+V。X5-2、X5-3
- 設定を開く: [判定不能] キーの記載が無い。「表示」メニューの「設定...」は X5-6
- 検索: [判定不能] 記載が無い
- 閉じる・終了: [確定] 検討モードを終えるのは Esc（X5-4）。アプリの終了のキーは [判定不能]
- 全画面: [判定不能] 記載が無い
- 変えられるか: [判定不能] 変える説明が無く、表示設定の窓の項目にも無い（X5-7）。実機は見ていない
- 衝突の扱い: [判定不能] 記載が無い
- 既定に戻す: [判定不能] 記載が無い
- 修飾キー: [確定] Windows の Ctrl+C / Ctrl+V を、Mac では Shift+Command+C / Shift+Command+V にする。X5-3
- ネイティブのメニュー: [確定] メニューがある。X5-6。OS の部品で描いているかは見ていない

### X6 Kifu for Windows / Mac（公開ページだけ）

- X6-1 [確定] Kifu for Windows のページ（V6.70）の V6.62→V6.63 の改良点に「棋譜用紙プレビューにショットカット Ctrl+J を追加」と「コメント検索機能を追加」がある。
  - 出典: http://kakinoki.o.oo7.jp/Kifuw.htm「【V6.62からV6.63の主な改良点】」
- X6-2 [確定] Kifu for Windows 7 のページ（V7.81）の V7.40 の改良点に「棋譜ウインドウ：マウスホイールに対応（設定でオフも可）」、V7.45 の改良点に「棋譜のコピーに Alt+Z を割り当て」と「新しいメニュ－が表示されない場合、ツールバーを右クリックし、カスタマイズ→メニュー→アプリケーションフレームメニューのリセットを実行して下さい。」がある。
  - 出典: http://kakinoki.o.oo7.jp/Kifuw7.htm「【V7.40の主な改良・変更点】」「【V7.45の主な改良・変更点】」
- X6-3 [確定] Kifu for Macintosh のページ（V2.20）に、V2.20 の改良点「Shift+指し手のクリックでコメント編集を可能に。」「連続再現中に、↑↓キーで速度変更可能に。」と、V2.04 の改良点「コメント編集中のキーコマンドを無効に」がある。Kifu for Mac 試作版のページ（V0.53）にキーの記載は無い。
  - 出典: http://kakinoki.o.oo7.jp/KifuMac.htm「【V2.20の主な改良点】」「【V2.04の主な改良点】」、kifu_mac.html

#### X6 の項目ごとの一覧

- 前・次: [判定不能] キーの記載が無い。棋譜ウインドウのマウスホイールは X6-2
- コピー・貼り付け: [確定] 棋譜のコピーが Alt+Z（Kifu for Windows 7 の V7.45）。X6-2
- 検索: [確定] コメント検索の機能がある。キーの記載は無い。X6-1
- ほかの13項目: [判定不能] 公開ページ7枚に記載が無い（語は「見つからなかったもの」）。アプリ内のヘルプと実機は見ていない

## 見つからなかったもの

### ShogiHome

- キーの割り当ての設定: src/common/settings/app.ts を keymap、keybind、hotkey、shortcut で探して、当たりは recordShortcutKeys の欄に関わる3か所（L143 の型、L228-229 の欄、L413 の既定値）だけ
- 既定に戻すボタン: AppSettingsDialog.vue を reset、restore、default で探して、当たりは画像の default-url と既定の棋譜の形式（defaultRecordFileFormat）だけ
- ページ側のほかのキーの処理: リポジトリの src/renderer にある .vue 90個と .ts 80個を全部取り、keydown、keyup で探して、当たりは src/renderer/helpers/dialog.ts の Escape と src/renderer/view/prompt/CommandInput.vue の Enter だけ。data-hotkey-scope は0件
- 分岐のキー: RecordView.vue の data-hotkey は L4、L7、L10、L13 の4つだけ。ホイールの処理も src/renderer/view を @wheel、onWheel、"wheel" で探して0件
- 見ていないもの: 実機。メニューのキーとページ側のキーのどちらが先に受けるかは確かめていない

### En Croissant

- 衝突の確認: src/components/settings と src/state/keybinds.ts を conflict、duplicate、already、collision、in use で探して0件
- 全画面と再読み込みのキー: src の .ts と .tsx の215ファイル（取っていないのは自動生成の src/bindings/generated.ts だけ）を f11、toggleFullscreen、setFullscreen、location.reload で探して、キーに結び付くのは src/routes/__root.tsx のメニューの定義だけ。ほかの当たりは ErrorComponent.tsx のボタンと Help の Clear Saved Data
- 公式のドキュメントの8ページを shortcut、keybind、keyboard、hotkey で探して、当たりは Manage Repertoire の1件
- 見ていないもの: 実機。X2-7 と X2-9 は実行して確かめていない

### lichess

- キーを変える設定: lila のファイルの一覧（16,667件）を、ファイル名で keymap、keybind、hotkey、shortcut で探して、当たりは modules/lobby の MultiKeyMap.scala と MultiKeyMapTest.scala（ロビーの処理）だけ。Pref.scala、PrefForm.scala、AccountPref.scala、preferences.xml を keyboard、shortcut、hotkey、keybind、keymap で探して、当たりは keyboardMove だけ。ui/analyse/src の settingsView.ts、keyboard.ts、ctrl.ts を keymap、keybind、hotkey、rebind、remap で探して0件
- 見ていないもの: ブラウザ自体のキー（全画面、タブを閉じるなど）と、対局の画面（ui/round）と問題の画面（ui/puzzle）のキー

### ShogiGUI

- 探した範囲: Google Sites のマニュアルの33ページ（本文と埋め込みの表）、https://shogigui.siganus.com/ のトップ、download.html、support.html、manuals/ の4ページ、よくある質問の写し。ページを文字にした74ファイル（マニュアルの埋め込みの表は別のファイルにした）
- 語: ショートカット、Ctrl、ctrl、キー、Shift、shift、Alt、alt、矢印、←、→、↑、↓、ホイール、Enter、Esc、ESC、スペース、Delete、Home、End、Page、F と数字（F1〜F12 の形）、割り当、割当、カスタマイズ、キー設定、キーボード、全画面、フルスクリーン、検索、mac、Mac
- 当たり: X4-1、X4-3、X4-4 のもの。ほかは画像の alt、URL の一部、「デスクトップにショートカットを作成」、評価値などの矢印の表示、空白文字の説明、Google Sites の Page details だけ
- 見ていないもの: 画面写真（「ユーザーインターフェース」の6枚、「棋譜ファイルを再生、編集」の7枚、「検討」の8枚）、メニューの実物、実機

### 将棋所

- 探した範囲: 版に挙げた15ページ
- 語: Ctrl、Command、Shift、Alt、ESC、Esc、Enter、Tab、スペースキー、ショートカット、アクセスキー、割り当、割当、カスタマイズ、キー設定、キーボード、キーを押、キーで、矢印、←、→、↑、↓、カーソルキー、方向キー、Home、End、PageUp、PageDown、ホイール、F11、全画面、フルスクリーン、盤面反転、反転、回転、上下、向き、先後、新規、終了、検索
- 当たり: X5-2〜X5-6 のもの。ほかは、反転と先後は局面編集の駒と評価値の符号、新規は掲示板とインストールと初期設定の文、終了は対局・解析・検討の終わりの文（キーに触れるのは X5-4 だけ）、Enter はエンジン設定の窓の不具合の修正、↓ は USI の説明の図、→ は Visual C++ のメニューの道順だけ。検索、全画面、F11、Home、End は0件
- 見ていないもの: 画像は Toolbar.png と KifuBranch2.png のほかは見ていない。メニューの実物と実機も見ていない

### Kifu for Windows / Mac

- 探した範囲: 版に挙げた7ページ
- 語: Ctrl、ctrl、ショートカット、ショットカット、キー、ホイール、Shift、Alt、Esc、ESC、Enter、スペース、←、→、↑、↓、矢印、割り当、カスタマイズ、全画面、検索、F11
- 当たり: X6-1〜X6-3 のもの。ほかは文字コード（Shift-JIS）、印刷とメールの「カスタマイズ可」、各種設定のカスタマイズ、メニューの道順の → だけ
- 見ていないもの: アプリ内のヘルプ、実機
