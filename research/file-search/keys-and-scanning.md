# 呼び出しのキーと軽い探し方の事実（取得日 2026-11-29）

検索の窓を開くキーの打ち方（修飾キーの2回押しと、Space から始まるキーの並び）と、索引のファイルを作らずにその場でファイルを探す道具（fd、ripgrep、fzf、snacks.nvim）が実際にどうしているかを、一次資料から集めた。方針と推奨は書かない。

等級の意味: [確定] は一次資料（ドキュメントのページ、README、ソース）を開いて確認したもの。[推定] は状況証拠から推したもので、何から推したかを出典の行に書く。[判定不能] は探しても決着しなかったもので、探した場所と検索語を出典の行に書く。

出典の書き方: GitHub のソースは「下の版の一覧で決めた短い名前@SHA の先頭8文字、パス、行番号（L）」で書く。行番号はその版のファイルの行。同じ項目で同じリポジトリが続くときは名前を省く。ウェブのページは題と節の名前で書く。ページは HTML か Markdown を取ってきて本文を読んだ。要約の道具は使っていない。

## 版

- IntelliJ IDEA のドキュメント、https://www.jetbrains.com/help/idea/ の下の次のページ、版はどれも "IntelliJ IDEA 2026.3 Help"、ライセンスは見ていない
  - Search everywhere: searching-everywhere.html（ページ末尾の日付 18 November 2026）と、その Markdown 版 searching-everywhere.html.md
  - Recent files and changes: recent-files-and-changes.html（ページ末尾の日付 17 August 2026）と、その Markdown 版
  - Configure keyboard shortcuts: configuring-keyboard-and-mouse-shortcuts.html.md
  - Advanced Settings: advanced-settings.html.md
  - 既定のキーマップの一覧: llms-keymap-macos.md と llms-keymap-windows.md。ページの Markdown 版はキーをアクションの名前で書き、この一覧を引くよう指している
- IntelliJ のソース、JetBrains/intellij-community、master の 74febb6b7bbfd3734ac5b6f683debea7a3b038db（2026-11-29T06:13:56Z）、読んだファイルの先頭の表記は Apache 2.0（リポジトリ直下の LICENSE.txt は "JETBRAINS OPEN-SOURCE BUILD TERMS" Version 1.3。GitHub API の判定は NOASSERTION）。短い名前は `intellij`
- Spacemacs、syl20bnr/spacemacs、develop の 4c7e273283737e93e8a2b39099ef4dc4b0ba5d1f（2026-11-27T20:37:31Z）、GPL-3.0。公式サイトの https://www.spacemacs.org/doc/DOCUMENTATION.html （Last-Modified: Sat, 28 Nov 2026 18:35:08 GMT）も開き、K2 で引いた文のうち leader、`SPC SPC`、which-key、`SPC f f`、`SPC f r` の文がリポジトリの doc/DOCUMENTATION.org と同じであることを確認した。短い名前は `spacemacs`
- Doom Emacs の本体、doomemacs/doomemacs、master の 6d98984005f85136851613be0541c63547d41dd4（2026-11-26T21:52:53Z）、MIT。短い名前は `doom`
- Doom Emacs のモジュール、doomemacs/modules、f054be8fcdd2a0446eb8259d76dd4f6f76acc0b7（2026-11-04T03:31:24Z。本体の上の版がサブモジュール sources/doom+ として指す版。main の HEAD 7b4068a6803a6068b2d230821f342a6e8623c709 は読んでいない）、MIT。短い名前は `modules`
- LazyVim のドキュメント、LazyVim/lazyvim.github.io、main の d4564060e33bc680fc2d8ff0b51a7091776222cd（2026-11-07T16:09:23Z）、リポジトリ直下に LICENSE のファイルは無い。公開ページ https://lazyvim.github.io/keymaps は http://www.lazyvim.org/keymaps へ転送され、K4 で引いた行と同じ記述があることを確認した。短い名前は `lazyvim-site`
- LazyVim の本体、LazyVim/LazyVim、main の 5c26fac21fd3896024a23f2dbc62b722f9a731db（2026-11-08T20:21:29Z。最新のリリースは v16.0.2）、Apache-2.0。短い名前は `LazyVim`
- VS Code のソース、microsoft/vscode、main の 6d819674258f6de6e5c918cc58e8ebc1664e91df（2026-11-29T00:41:56Z。最新のリリースは 1.148.0）、MIT。短い名前は `vscode`
- VS Code のドキュメント、microsoft/vscode-docs、main の 1fe2a3edbeaf6c255e968d706ee350fb862b5d2c（2026-11-26T23:51:39Z）、LICENSE.md は文書を CC BY 3.0 US、コードを MIT とする。公開ページ https://code.visualstudio.com/docs/configure/keybindings と https://code.visualstudio.com/updates/v1_54 も開いた。短い名前は `vscode-docs`
- fd、sharkdp/fd、タグ v10.5.2 の b2a287b3993768e0ec52f0852916917f23fb2a38（2026-11-07T06:54:47Z。master の HEAD は読んでいない）、Cargo.toml の表記は "MIT OR Apache-2.0"。短い名前は `fd`
- ripgrep、BurntSushi/ripgrep、タグ 16.0.0 の 669cb4c755db20b26c3af3d923c042ae224c7496（2026-11-22T22:51:44Z）、Cargo.toml の表記は "Unlicense OR MIT"。短い名前は `ripgrep`
- ripgrep の作者の記事「ripgrep is faster than {grep, ag, git grep, ucg, pt, sift}」、https://burntsushi.net/ripgrep/ （https://blog.burntsushi.net/ripgrep/ から転送）、記事の日付は Sep 23, 2016、ページ末尾の表記は UNLICENSE と MIT の二重。出典では「記事」と書き、節の名前を添える
- fzf、junegunn/fzf、master の ed173e71e44b2a5fa6264ecf232a153dee6994d0（2026-11-24T12:48:56Z。最新のリリース v0.75.0 は読んでいない）、MIT。短い名前は `fzf`
- snacks.nvim、folke/snacks.nvim、main の 882c996cf28183f4d63640de0b4c02ec886d01f2（2026-05-25T16:45:38Z。最新のリリースは v2.31.0）、Apache-2.0。短い名前は `snacks`

## 事実

### K1 IntelliJ IDEA の Search Everywhere と Recent Files

- K1-1 [確定] Search Everywhere は、メインメニューの Navigate | Search Everywhere か、Shift を2回押して開く。開いた直後は、既定で最近のファイルの一覧を出す。
  - 出典: Search everywhere「Search everywhere」の手順1
- K1-2 [確定] 既定のキーマップでの割り当ては、macOS が `⇧ ⇧`、Windows が `Shift Shift`（アクションの ID は `SearchEverywhere`）。
  - 出典: llms-keymap-macos.md と llms-keymap-windows.md の "Search Everywhere (`SearchEverywhere`)" の行
- K1-3 [確定] 開いた窓でもう一度 Shift を2回押すと（Alt+N でも）、Include non-project items の欄が選ばれ、プロジェクトの外の項目も結果に入る。All 以外のタブでは All Places を選ぶ。
  - 出典: Search everywhere「Search everywhere」の手順1の続き
- K1-4 [確定] 探す対象について、ページの冒頭は「ファイル、アクション、クラス、シンボル、設定、UI の要素、Git のあらゆるものを1つの入口から探せる」と書く。窓の中では Tab で、探す範囲をクラス、ファイル、シンボル、アクションなどへ切り替える。
  - 出典: Search everywhere の冒頭の段落、「Search everywhere」の手順2
- K1-5 [確定] ページの最初の図には、タブ All、Classes、Files、Symbols、Actions、Text の6つと、Include non-project items の欄が写っている。一覧の下にはコードの欄があり、その下端に org/mytest/Main.java と Open In Right Split が写っている。
  - 出典: Search everywhere の図 https://resources.jetbrains.com/help/img/idea/2026.3/search_all_window.png
- K1-6 [推定] 図の一覧の下のコードの欄は、一覧で選んでいる項目の中身を見せる欄である。
  - 出典: 推した根拠は K1-5 の図。一覧で選んでいる行が Main.java で、欄のコードが `public class Main` を含み、欄の下端のパスが org/mytest/Main.java。ページの本文にこの欄の説明は無い（Markdown 版を "preview" で検索して0件）
- K1-7 [確定] 範囲を初めから絞って開くキーもある。クラスは Ctrl+N（macOS は ⌘ O、`GotoClass`）、ファイルとディレクトリは Ctrl+Shift+N（macOS は ⌘ ⇧ O、`GotoFile`）、シンボルは Ctrl+Alt+Shift+N（macOS は ⌘ ⌥ O、`GotoSymbol`）、アクションは Ctrl+Shift+A（macOS は ⌘ ⇧ A、`GotoAction`）。ファイルの検索は CamelCase と snake_case に対応する、と書く。
  - 出典: Search everywhere「Search everywhere」の手順2の一覧、llms-keymap-windows.md と llms-keymap-macos.md の該当の行
- K1-8 [確定] 検索欄に `/` を打つと設定のグループの一覧を出し（`/plugins`、`/appearance`、`/system`、`/inspections`、`/registry`、`/intentions`、`/templates`、`/vcs`）、式を打つと計算の結果を出す。
  - 出典: Search everywhere「Search for settings and plugins」「Evaluate mathematical expressions」
- K1-9 [確定] タブは Advanced Settings の Search Everywhere の節で足したり消したりできる。例として Git のタブ（ブランチやコミットを探す）を挙げる。Database のタブを出す設定（Show Database tab in Search Everywhere）もある。Text のタブ（文字列の検索。大文字小文字の区別と正規表現も使える）は既定で有効で、Show text search results in Search Everywhere を外すと止まる。
  - 出典: Search everywhere「Manage tabs for Search Everywhere」「Manage text search in Search Everywhere」、Advanced Settings の「Search Everywhere」と「Database」の表
- K1-10 [確定] Advanced Settings の Search Everywhere の節には、Show recent files at the top of results list（一致の度合いで並べる代わりに、最近のファイルを先に出す）と、Contributors waiting timeout (ms)（結果の出所が遅いときに、まとめて出すために待つ上限。既定 2,000 ms）がある。
  - 出典: Advanced Settings の「Search Everywhere」の表
- K1-11 [確定] 2回押しの割り当てを変えるには、Settings の Keymap で Search Everywhere を探し（Navigate の下にある）、ダブルクリックか右クリックで追加、削除、編集を選ぶ。
  - 出典: Search everywhere「Customize the Search Everywhere window shortcut」、Configure keyboard shortcuts「Customize double-modifier shortcuts」
- K1-12 [確定] 2回押しの割り当てをまとめて止める設定は、Settings の Advanced Settings の User Interface の節にある Disable double modifier key shortcuts。説明は「Shift や Ctrl のような、同じキーを2回押す割り当てを止める」。2回押しの割り当てには、Shift 2回の Search Everywhere のほかに Ctrl 2回の Run Anything がある。
  - 出典: Configure keyboard shortcuts「Customize double-modifier shortcuts」「Disable double-modifier shortcuts」、Advanced Settings の「User Interface」の表
- K1-13 [確定] 2回押しの間隔の値は、ドキュメントの4ページ（Search everywhere、Recent files and changes、Configure keyboard shortcuts、Advanced Settings）に書いていない（探し方は「見つからなかったもの」）。ソースでは、1回目の押下、1回目の離し、2回目の押下のそれぞれの時刻から、次の同じ修飾キーのイベントまでの間が 300 ms を超えると、それまでの押下を捨てる。間が 500 ms 以下ならそのイベントも捨て、500 ms を超えていれば、その押下を新しい1回目として数える。アクションを実行するのは2回目に離したとき。
  - 出典: intellij@74febb6b platform/platform-impl/src/com/intellij/openapi/keymap/impl/ModifierKeyDoubleClickHandler.kt L419-441, L490-527。master の版で、2026.3 のリリースのブランチは読んでいない
- K1-14 [確定] 同じファイルでは、ほかのキーのイベントから 100 ms 未満に来た修飾キーの押下を、修飾キーだけの2回押しの判定に使わない。Esc と Tab はこの記録を消すので、直後でも判定に使う。ファイル冒頭のコメントは「2回押しを判定する時間の値は Search Everywhere（Shift 2回）に合わせて調整したもので、変えるときは Search Everywhere の動きが壊れないようにすること」という趣旨を書く。
  - 出典: intellij@74febb6b 同じファイル L58-63, L430-433, L454-460
- K1-15 [確定] Recent Files の窓のキーは、macOS が ⌘ E、Windows が Ctrl+E（`RecentFiles`）。窓でもう一度押すか Show edited only を選ぶと、最近編集したファイルだけになる。窓の中で打つと、その場で絞り込む。
  - 出典: Recent files and changes「Find recent files」、llms-keymap-macos.md と llms-keymap-windows.md の "Recent Files (`RecentFiles`)" の行
- K1-16 [確定] 近い機能に Recent Locations（macOS は ⌘ ⇧ E、Windows は Ctrl+Shift+E、`RecentLocations`）があり、最近見たか変えたコードの場所を、コードの断片つきで新しい順に出す。コードの文字、ファイル名、パンくずで検索できる。
  - 出典: Recent files and changes「Find recent locations」、同じ2つのキーマップの "Recent Locations" の行

### K2 Spacemacs

- K2-1 [確定] leader の既定は SPC で、`dotspacemacs-leader-key` で変えられる。Emacs の編集スタイルでは leader は M-m（`dotspacemacs-emacs-leader-key`）。
  - 出典: spacemacs@4c7e2732 doc/DOCUMENTATION.org L816-817, L910-917, L1972-1976、core/templates/dotspacemacs-template.el L241-253、core/core-dotspacemacs.el L307-310
- K2-2 [確定] `SPC f f` は "open file"（ファイルを開く）。Helm の層はこれを `spacemacs/helm-find-files` に割り当てる。`SPC f r` は "open a recent file" で、Helm の層では `helm-recentf`。
  - 出典: doc/DOCUMENTATION.org L2573-2600（L2586, L2597）、layers/+completion/helm/packages.el L112, L115
- K2-3 [確定] `SPC SPC` は Emacs のコマンドの実行（M-x）。leader の後のこの SPC は `dotspacemacs-emacs-command-key`（既定 "SPC"）で変えられる。Helm の層はこれを `spacemacs/helm-M-x-fuzzy-matching` に割り当てる（amx の層を使うときを除く）。
  - 出典: doc/DOCUMENTATION.org L1962-1970、core/templates/dotspacemacs-template.el L244-246、core/core-dotspacemacs.el L334-337、layers/+completion/helm/packages.el L183-187
- K2-4 [確定] 補完と絞り込みの仕組みは Helm（既定）か Ivy で、ivy の層を入れなければ Helm が自動で有効になる、と書く。設定ファイルの雛形の層の一覧には helm が入っている。
  - 出典: doc/DOCUMENTATION.org L2013-2017、core/templates/dotspacemacs-template.el L33-56（L45）
- K2-5 [確定] leader の後に押せるキーの一覧: normal モードで SPC を押すたびに、使えるキーと対応するコマンドを並べたヘルプのバッファ（which-key）を出す、と書く。出るまでの待ちは `dotspacemacs-which-key-delay`（秒）で変えられ、既定は 0.4。
  - 出典: doc/DOCUMENTATION.org L2033-2039、core/templates/dotspacemacs-template.el L307-309、core/core-dotspacemacs.el L431-437
- K2-6 [確定] 仕組みは which-key のパッケージ（justbur/emacs-which-key）。Spacemacs は `which-key-idle-delay` に `dotspacemacs-which-key-delay` を入れ、`which-key-idle-secondary-delay` を 0.01 にし、起動時に `which-key-mode` を有効にする。変数の説明は「キーの並びを打ち終えていないとき、最後の打鍵からこの秒数で which-key のバッファを出す。`which-key-idle-delay` を設定するのと同じ」。
  - 出典: layers/+distributions/spacemacs-bootstrap/packages.el L350-358, L619、core/core-dotspacemacs.el L431-435

### K3 Doom Emacs

- K3-1 [確定] 本体の README は、キーの体系を leader と localleader が中心だと書き、evil を使う人の leader を SPC、localleader を SPC m とする。leader のキーは変数 `doom-leader-key`（既定 "SPC"）。
  - 出典: doom@6d989840 README.md L89-91、modules/doom/compat/+keybinds.el L11-14
- K3-2 [確定] `SPC .` と `SPC f f` は、どちらも説明 "Find file" で、Emacs の `find-file` を呼ぶ。vertico モジュールの README は、この2つを "Jump to file from current directory"、別の表で "Browse from current directory" と書き、`C-c C-e` で wdired のバッファへ書き出せると書く。
  - 出典: modules@f054be8f modules/config/default/+evil-bindings.el L347, L506、modules/completion/vertico/README.org L101-102, L162, L174
- K3-3 [確定] `SPC SPC` は説明 "Find file in project" で、`projectile-find-file` を呼ぶ。`SPC p f` も同じコマンド。vertico の README はこの2つを "Jump to file in project"、別の表で "Find file in project" と書く。
  - 出典: modules@f054be8f modules/config/default/+evil-bindings.el L361, L759、modules/completion/vertico/README.org L101, L163
- K3-4 [確定] これらの割り当ては、`:editor evil` を有効にし、`:config default` に `+bindings` を付けたときに読み込む +evil-bindings.el にある。本体の init.el の見本は `vertico`、`(evil +everywhere)`、`(default +bindings +smartparens)` を有効にしている。
  - 出典: modules@f054be8f modules/config/default/config.el L398-412、doom@6d989840 static/init.example.el L29, L57, L201
- K3-5 [確定] `projectile-find-file` が使うファイルの一覧は、Doom が `projectile-generic-command` に入れた関数が作る。fd（`fdfind` か `fd`）があれば fd を `.` と `projectile-git-fd-args` で、無ければ `rg -0 --files --follow --color=never --hidden` を、どちらも無ければ `find . -type f` を走らせる。コメントは「fd は git ls-files、find、projectile の VCS ごとのコマンドよりかなり速く、.gitignore に従う」と書く。`projectile-indexing-method` は `'hybrid`。
  - 出典: doom@6d989840 modules/doom/compat/+projectile.el L5-14, L134-157, L158-207
- K3-6 [確定] この設定を持つ互換モジュール（`:doom compat`）は、README に「v3 が出るまで常に有効」と書いてあり、`+projectile` の指定で +projectile.el を読む。
  - 出典: doom@6d989840 modules/doom/compat/README.org L11、modules/doom/compat/init.el L133
- K3-7 [確定] `SPC f r` は説明 "Recent files" で `recentf-open-files` を呼ぶ。vertico モジュールはこのコマンドを `consult-recent-file` に置き換える（remap）。vertico の README は "Find recently opened file" と書く。
  - 出典: modules@f054be8f modules/config/default/+evil-bindings.el L513、modules/completion/vertico/config.el L119、modules/completion/vertico/README.org L164
- K3-8 [確定] leader の後のキーの一覧は which-key で出す。本体は最初の入力のときに `which-key-mode` を有効にし、`which-key-idle-delay` を 1.0、`which-key-idle-secondary-delay` を 0.1 にする。
  - 出典: doom@6d989840 lisp/doom-emacs.el L1956-1972

### K4 LazyVim

- K4-1 [確定] 既定の leader は `<space>`、localleader は `\`。設定では `vim.g.mapleader = " "`、`vim.g.maplocalleader = "\\"`。
  - 出典: lazyvim-site@d4564060 docs/keymaps.md L13-14、docs/configuration/general.md L52-55、LazyVim@5c26fac2 lua/lazyvim/config/options.lua L2-3
- K4-2 [確定] Keymaps のページの冒頭は、which-key.nvim を使い、`<space>` などのキーを押すとそのキーで始まる割り当ての一覧を窓に出す、と書く。
  - 出典: lazyvim-site@d4564060 docs/keymaps.md L7-9
- K4-3 [確定] `<leader>ff` と `<leader><space>` は、どちらも "Find Files (Root Dir)"（ルートのディレクトリの下のファイルを探す）。`<leader>fF` は "Find Files (cwd)"。
  - 出典: lazyvim-site@d4564060 docs/keymaps.md L215, L228-229（snacks.nvim の節）
- K4-4 [確定] `<leader>fr` は "Recent"（最近のファイル）。`<leader>fR` は "Recent (cwd)"。
  - 出典: lazyvim-site@d4564060 docs/keymaps.md L232-233
- K4-5 [確定] ファイルなどを選ぶ窓（picker）は `vim.g.lazyvim_picker` で snacks、fzf、telescope から選ぶ。既定は "auto" で、`:LazyExtras` で有効にしたもの（設定で読み込んだものを含む）を snacks、fzf、telescope の順に探して使う。どれも有効でなければ snacks を使う。設定のディレクトリの lazyvim.json に記録した install_version が 8 未満の導入（記録が無ければ 7 とみなす。lazyvim.json が無い新しい導入では 8 を記録する）では、順を fzf、snacks、telescope にし、どれも有効でなければ fzf を使う。
  - 出典: LazyVim@5c26fac2 lua/lazyvim/config/options.lua L12-16、lua/lazyvim/config/init.lua L140-167, L357-407, L420-447
- K4-6 [確定] snacks の picker では、`<leader>ff` と `<leader><space>` は `LazyVim.pick("files")` で、snacks の `files` を、作業ディレクトリをルートのディレクトリ（`LazyVim.root()`）にして開く。`<leader>fr` は `LazyVim.pick("oldfiles")` で、snacks の `recent`（docs の説明は "Find recent files"）を開く。
  - 出典: LazyVim@5c26fac2 lua/lazyvim/plugins/extras/editor/snacks_picker.lua L10-23, L62, L68-72、lua/lazyvim/util/pick.lua L41-64、snacks@882c996c docs/picker.md L2191-2197
- K4-7 [確定] ルートのディレクトリを決める既定は `vim.g.root_spec = { "lsp", { ".git", "lua" }, "cwd" }`。コメントは、要素は `lsp` や `cwd` のような検出の関数の名前、`.git` や `lua` のようなパターン、または関数、と書く。
  - 出典: LazyVim@5c26fac2 lua/lazyvim/config/options.lua L28-33
- K4-8 [確定] fzf と telescope の picker でも、`<leader><space>` と `<leader>ff` は同じ "Find Files (Root Dir)"、`<leader>fr` は "Recent"（それぞれ `FzfLua oldfiles`、`Telescope oldfiles`）。
  - 出典: LazyVim@5c26fac2 lua/lazyvim/plugins/extras/editor/fzf.lua L218, L223, L226、lua/lazyvim/plugins/extras/editor/telescope.lua L97, L106, L109

### K5 VS Code の修飾キーの2回押し

- K5-1 [確定] 書ける。1.54（2021年2月版）のリリースノートは、同じ修飾キーを2回押す割り当て（`shift shift`、`alt alt`、`ctrl ctrl`、`cmd cmd` / `meta meta` / `win win`）を定義できるようになり、`keybindings.json` に手で書く、と書く。例は `{ "key": "shift shift", "command": "workbench.action.quickOpen" }`。
  - 出典: vscode-docs@1fe2a3ed release-notes/v1_54.md L1-10, L145-151、公開ページ https://code.visualstudio.com/updates/v1_54「Modifier only keybindings」
- K5-2 [確定] 同じリリースノートの貢献の一覧に、この機能の PR #115190（"Feature: Shift Shift, Ctrl Ctrl, Alt Alt Keybinds (Double press modifer keybind support)"）がある。
  - 出典: vscode-docs@1fe2a3ed release-notes/v1_54.md L588
- K5-3 [確定] ソースでは、2回押しの判定をキーを離したとき（keyup）に行う。修飾キーだけを離すとそれを覚え、300 ms 以内に同じ修飾キーだけをもう一度離すと、その修飾キー2つの並びとして割り当てを探して実行する。300 ms を過ぎるか、別の修飾キーを離すか、修飾キーでないキーを離すと忘れる。ソースのコメントは "for single modifier chord keybindings (e.g. shift shift)" と書く。
  - 出典: vscode@6d819674 src/vs/workbench/services/keybinding/browser/keybindingService.ts L293-303、src/vs/platform/keybinding/common/abstractKeybindingService.ts L249-304, L306-338
- K5-4 [確定] 修飾キーをほかのキーと一緒に押していたときは、その修飾キーを単独の押下として数えない。IME で変換中の打鍵（`KeyCode.KEY_IN_COMPOSITION`）も数えない。
  - 出典: vscode@6d819674 src/vs/platform/keybinding/common/abstractKeybindingService.ts L33-40, L249-266, L293-303
- K5-5 [確定] 対象の修飾キーは `ctrl`、`shift`、`alt`、`meta` の4つ（型 `SingleModifierChord`）。ほかの修飾を伴わずに修飾キー1つだけを押した打鍵がこれに当たる。`keybindings.json` の `"shift shift"` は、`shift` の後に `+` か `-` が続かないので、修飾ではなくキーとして読まれ、2打の並びになる。
  - 出典: vscode@6d819674 src/vs/base/common/keybindings.ts L235、src/vs/platform/keybinding/common/usLayoutResolvedKeybinding.ts L94-108、src/vs/base/common/keybindingParser.ts L11-101、src/vs/platform/keybinding/common/resolvedKeybindingItem.ts L31-35
- K5-6 [確定] Keyboard Shortcuts エディタのキーを記録する欄では `shift shift` を入力できない、とソースのコメントにある（「割り当てとしては許すが、この欄では1回目の shift が未完了の扱いになるので入力できない。これは退行ではない」）。
  - 出典: vscode@6d819674 src/vs/workbench/contrib/preferences/browser/keybindingWidgets.ts L116
- K5-7 [確定] Electron のメニューのアクセラレータは修飾キーだけの割り当て（例 "shift shift"）を扱えないので、その割り当てはメニューのアクセラレータにしない（null を返す）。
  - 出典: vscode@6d819674 src/vs/platform/keybinding/common/baseResolvedKeybinding.ts L41-50
- K5-8 [確定] Keyboard shortcuts のドキュメントの Accepted keys の節は、修飾を `Ctrl+` などの前置きとしてだけ挙げ、キーの一覧に shift、ctrl、alt、meta を入れていない。2回押しの記述は無い。
  - 出典: vscode-docs@1fe2a3ed docs/configure/keybindings.md L175-195。公開ページ https://code.visualstudio.com/docs/configure/keybindings の本文を "shift shift"、"ctrl ctrl"、"single modifier"、"double"、"twice" で検索して0件
- K5-9 [判定不能] VS Code に同梱の既定の割り当てに、修飾キーの2回押しを使うものがあるか。
  - 出典: 探した場所は GitHub のコード検索（microsoft/vscode の既定ブランチの索引。版は固定できない）。`"KeyChord(KeyCode.Shift"`、`"KeyChord(KeyCode.Ctrl"`、`"ctrl ctrl"`、`"meta meta"`、`"cmd cmd"` は0件。`"alt alt"` はテストの3ファイルだけ。`"shift shift"` はコメントを持つ5ファイルだけ。コード検索は全件の網羅を保証しない

### K6 fd

- K6-1 [確定] README の Features は、"Very fast due to parallelized directory traversal"（ディレクトリの走査を並列にしているので速い）と書く。パターンは既定で正規表現で、glob も使える。
  - 出典: fd@b2a287b3 README.md L17-19
- K6-2 [確定] README は、fd の速さの多くを `regex` と `ignore` の2つのクレート（ripgrep も使うもの）に負う、と書く。正規表現の構文は regex クレートの文書を指す。
  - 出典: fd@b2a287b3 README.md L63, L389-390
- K6-3 [確定] ソースでは、走査に `ignore` クレートの `WalkBuilder` を使い、`threads(config.threads).build_parallel()` で並列の walker を作る。隠しファイル、`.gitignore`、`.ignore`、`.fdignore`、大域の ignore のファイルの扱いは、この builder の設定で決める。依存は `ignore = "0.4.28"`、`regex = "1.12.2"`。
  - 出典: fd@b2a287b3 src/walk.rs L15, L345-401、Cargo.toml L37-38
- K6-4 [確定] スレッドの数の既定は、使える CPU の数（`available_parallelism`）で、上限は 64。`-j` / `--threads` で変える。探索のスレッドから出力のスレッドへは、スレッド数の2倍の容量のチャネルで、結果をまとめて送る。
  - 出典: fd@b2a287b3 src/cli.rs L573-576, L803-814、src/walk.rs L45-120, L621
- K6-5 [確定] 既定では、隠しファイルと隠しディレクトリ、`.gitignore` に当たるものを探さない。`-H` で隠しを、`-I` で ignore を外し、`-HI` か `-u` で全部を探す。
  - 出典: fd@b2a287b3 README.md L25-26, L124-143
- K6-6 [確定] 結果の出し方: 出力のスレッドは、初めは結果をためる。探索が 100 ms 以内に終われば、ためた結果を並べ替えて出す。100 ms を過ぎるか、ためた数が 1000 件を超えると、その時点から届いた順に流して出す。100 ms は、help に出ない指定 `--max-buffer-time` で変えられる。
  - 出典: fd@b2a287b3 src/walk.rs L24-33, L122-125, L155-156, L182-244, L268-284、src/cli.rs L578-583
- K6-7 [確定] README の速さの比べの条件: 作者のホームディレクトリ（約 750,000 のサブディレクトリ、約 400 万のファイル）で、`[0-9].jpg` で終わるファイルを探す。計測は hyperfine。ディスクのキャッシュが温まった状態で測り、冷えた状態でも傾向は同じ、と書く。fd には公平に比べるため `-u` を付けた（付けないと、隠しと ignore に当たる道を辿らずに済むため）。
  - 出典: fd@b2a287b3 README.md L350-375
- K6-8 [確定] README の速さの比べの数: `find ~ -iregex '.*[0-9]\.jpg$'` が平均 19.922 s（± 0.109 s）、`find ~ -iname '*[0-9].jpg'` が平均 11.226 s（± 0.104 s）、`fd -u '[0-9]\.jpg$' ~` が平均 854.8 ms（± 10.0 ms）。fd は `find -iregex` の約23倍、`find -iname` の約13倍速く、どれも同じ 546 件を見つけた、と書く。
  - 出典: fd@b2a287b3 README.md L357-382
- K6-9 [確定] README は、これは1台の機械での1つの比べで、環境によって結果は変わりうると断り、計測の台本を sharkdp/fd-benchmarks に置いている。機械の仕様（CPU、ディスク、OS）は書いていない。
  - 出典: fd@b2a287b3 README.md L384-387。仕様の記述は Benchmark の節（L350-390）に無い

### K7 ripgrep

- K7-1 [確定] README の "Is it really faster than everything else?" の節は、速い理由を5つ挙げる。(1) Rust の regex エンジンの上に作ってあり、そのエンジンは有限オートマトン、SIMD、積極的なリテラルの最適化を使う。(2) UTF-8 の復号を決定性有限オートマトンに組み込み、Unicode に対応したまま速さを保つ。(3) メモリマップでの検索と、中間バッファで少しずつ読む検索の両方を持ち、前者は単一のファイルに、後者は大きなディレクトリに向くので、自動で選ぶ。(4) `.gitignore` のパターンを `RegexSet` で当て、1つのパスに複数の glob を同時に照合する。(5) `crossbeam` と `ignore` による、ロックの無い並列の再帰的なディレクトリの走査を使う。
  - 出典: ripgrep@669cb4c7 README.md L183-208
- K7-2 [確定] 既定で `.gitignore` の規則に従い、隠しファイルとディレクトリ、バイナリのファイルを飛ばす。`rg -uuu` で自動の絞り込みをすべて外す。
  - 出典: ripgrep@669cb4c7 README.md L3-6
- K7-3 [確定] 記事は、ファイルを集める段で、ディレクトリの走査の stat の呼び出しを必要最小限にしていること、`.gitignore` の規則をパスごとに1つずつ当てないことが性能の鍵であること、探す仕事をロックの無い Chase-Lev の work-stealing のキューで探索のスレッドに配ることを書く。
  - 出典: 記事「Anatomy of a grep」の「Gathering files to search」、「Conclusions」
- K7-4 [確定] 記事のリテラルの探し方: Boyer-Moore の候補を見つけるのに `memchr`（SIMD で1回に16バイトを見る実装が多い）を使う。Rust の regex は正規表現から先頭と末尾のリテラルを取り出し、まずリテラルで候補を探して、一致かどうかを判定するときだけ正規表現のエンジンに入る。行ごとに結果を返すので、`\w+foo\d+` の `foo` のような内側のリテラルで候補の行を見つけ、その行にだけ正規表現を当てる。複数のリテラル（`foo|bar`）には Aho-Corasick か、SIMD の Teddy を使う。
  - 出典: 記事「Anatomy of a grep」の「Literal optimizations」
- K7-5 [確定] 記事によると、rg は `memchr` に渡すバイトを、256 のバイトの頻度の表から「いちばん珍しい」と推したバイトにする（普通の Boyer-Moore は最後のバイトを使う）。
  - 出典: 記事「Single file benchmarks」の「subtitles_literal」の分析
- K7-6 [確定] 記事は、1行ずつ探さず大きなバイトの塊をまとめて探すこと、ripgrep は大きさが一定の中間バッファで少しずつ読む方式を持ち、どのファイルにも標準入力のような流れにも使えることを書く。
  - 出典: 記事「Anatomy of a grep」の「Mechanics」
- K7-7 [確定] 記事の結論: メモリマップは、多数の小さなファイルを並列に探すときは遅く、大きな1つのファイルを探すときは速い（Linux x86_64 で。VM の中ではメモリマップにさらに不利がありうる）。Linux のソースの比べでは、メモリマップを使わないことを rg の速さの理由の1つに挙げる。単一のファイルの比べでは、メモリマップを使う rg が使わない rg より約25%速く、rg は少数のファイルを探すとわかっているときだけメモリマップを使う、と書く。
  - 出典: 記事「Code search benchmarks」の「linux_literal」の分析、「subtitles_literal」の分析、「Conclusions」
- K7-8 [確定] 16.0.0 のソースでは、メモリマップを自動で使うのは、探す対象として渡したパスが10個以下で、そのすべてがファイルのときだけ。それ以外は使わない。`--mmap` で常に試し、`--no-mmap` で使わない。
  - 出典: ripgrep@669cb4c7 crates/core/flags/hiargs.rs L239-265、crates/core/flags/defs.rs L4424-4467
- K7-9 [確定] 同じ版のソースでは、macOS ではメモリマップを使わない（有効でも `None` を返して通常の読み込みになる）。コメントは issue #36 と PR #3246 を指す。
  - 出典: ripgrep@669cb4c7 crates/searcher/src/searcher/mmap.rs L58-79
- K7-10 [推定] README の (3) の「自動で選ぶ」の中身は、K7-8 と K7-9 の条件である。
  - 出典: 推した根拠は、`MmapMode::Auto` を具体的な選択に変える分岐が hiargs.rs L251-262 にあり、mmap.rs の `open` が macOS を除くこと。ほかに選ぶ箇所が無いかはリポジトリ全体を探していない
- K7-11 [確定] 並列の走査は `ignore` クレートの walker で、スレッドごとの LIFO のスタックと work stealing（crossbeam-deque）を使い、各スレッドを深さ優先で動かす。コメントは「.gitignore の多い広いディレクトリでは、幅優先の走査は悲惨な結果になる」と書く。
  - 出典: ripgrep@669cb4c7 crates/ignore/src/walk.rs L12, L1691-1715
- K7-12 [確定] `--files` は、探すはずのファイルを、探さずに1行ずつ出す。
  - 出典: ripgrep@669cb4c7 crates/core/flags/defs.rs L2133-2156

### K8 fzf

- K8-1 [確定] README の Usage: fzf は対話の検索窓を開き、一覧を標準入力から読み、選んだ項目を標準出力へ書く。標準入力をつながないときは、今のディレクトリの下を自分で辿ってファイルの一覧を作る。この既定は `$FZF_DEFAULT_COMMAND`（一覧を作るコマンド。入力が端末のときに使う）か、`--walker` などの指定で変えられる。
  - 出典: fzf@ed173e71 README.md L283-303, L426-430
- K8-2 [確定] 組み込みの走査（built-in walker）の既定は `--walker=file,follow,hidden`、`--walker-skip=.git,node_modules`。ソースは charlievieth/fastwalk（v1.0.14）の `Walk` を使う。README は、`.gitignore` に従って辿るには fd、ripgrep、the silver searcher を使える、と書き、fd を一覧の元にする例（`export FZF_DEFAULT_COMMAND='fd --type f --strip-cwd-prefix'`）を載せる。
  - 出典: fzf@ed173e71 man/man1/fzf.1 L1343-1366、src/reader.go L16, L270-276, L366-380、go.mod L4、README.md L1084-1110
- K8-3 [確定] 入力は流れのまま読む。64 KiB ずつ読み、改行（`--read0` なら NUL）ごとに1項目にして一覧へ足し、新しい項目がある印を立てる。別の goroutine が 10 ms ごとにこの印を見て本体へ知らせる。新しい項目が無い間は、見る間隔を 5 ms ずつ延ばし、上限は 50 ms。
  - 出典: fzf@ed173e71 src/constants.go L15-20、src/reader.go L51-73, L153-239
- K8-4 [確定] 本体は知らせを受けるたびに、その時点までに読んだ項目の写し（snapshot）を取り、照合をやり直す（コメントの流れは「Reader が EvtReadNew を出し、Matcher がやり直す」「Matcher が EvtSearchFin を出し、Terminal が一覧を更新する」）。読んでいる間は、1回の処理ごとに待ちを 10 ms ずつ延ばし（上限 100 ms）、打鍵で検索し直した回はその待ちを入れない。
  - 出典: fzf@ed173e71 src/core.go L16-22, L420-480, L588-589, L635-640、src/constants.go L12-13
- K8-5 [確定] `--sync` を付けると、入力の流れが終わり、最初の絞り込みとそれに結んだ動作が済むまで検索窓を出さない、と man は書く。
  - 出典: fzf@ed173e71 man/man1/fzf.1 L225-229、src/core.go L353-356
- K8-6 [確定] 項目は 1024 件ずつの塊（chunk）にまとめる。照合は、ワーカーの goroutine が塊を1つずつ取り合って並列に行う。ワーカーの数は、`--threads` を指定しなければ CPU の数（`runtime.NumCPU()`）で、塊の数を超えない。man は `--threads` の既定を `min(8 * NUM_CPU, 32)` と書いており、この版のソースの既定と一致しない。
  - 出典: fzf@ed173e71 src/constants.go L39-40、src/chunklist.go L5-7、src/matcher.go L58-64, L179-198、src/options.go L3452-3458、man/man1/fzf.1 L1332-1334
- K8-7 [確定] 照合の算法は2つある。v1（`FuzzyMatchV1`）は、本文を前から1回見て最初の「あいまいな」一致を O(n) で見つけ、最後の文字の位置から後ろへ戻って、より短い一致が無いかを探す。最初の一致しか見ないので、いちばん点の高い一致を見つけるとは限らない。
  - 出典: fzf@ed173e71 src/algo/algo.go L5-21
- K8-8 [確定] v2（`FuzzyMatchV2`）は Smith-Waterman 法を変えたもので、点の基準でいちばん高い一致を見つける。元の算法と違い、パターンの文字の省略と不一致を許さない。一致があれば O(nm)、無ければ O(n)（n は項目の長さ、m はパターンの長さ）。既定は v2 で、`--algo=v1` で v1 にする。man は v2 を「最適な点（品質）」、v1 を「速いが最適な結果を見つけるとは限らない（性能）」と書く。
  - 出典: fzf@ed173e71 src/algo/algo.go L23-37、man/man1/fzf.1 L103-110、src/options.go L740, L955-958
- K8-9 [確定] v2 でも、項目の長さとパターンの長さの積がワーカーごとの作業領域（int16 で 100 × 1024 個）を超えるとき、またはパターンが1000文字を超えるときは v1 に切り替える。
  - 出典: fzf@ed173e71 src/algo/algo.go L736-742、src/constants.go L43-45、src/matcher.go L185-189
- K8-10 [確定] 点の基準（algo.go 冒頭の説明）: 語の頭や camelCase の大文字のような特別な位置での一致を好む。パターンの最初の文字が特別な位置に当たると、その加点を定数倍（2倍）する。一致の文字の間の空き（gap）には減点があり、空きが長いほど増えるので、空きが8文字を超えると加点は打ち消される。連続して一致する塊の各文字にも加点する。
  - 出典: fzf@ed173e71 src/algo/algo.go L39-77, L140-145
- K8-11 [確定] 点の値: 一致1文字 16、空きの始まり -3、空きの続き -1、語の境界 8、語でない文字 8、camelCase と数字の始まり 7、連続の最低 4、最初の文字の倍率 2。既定の scheme では、空白の後の境界が 10、区切りの文字（`/`、`,`、`:`、`;`、`|`）の後の境界が 9。
  - 出典: fzf@ed173e71 src/algo/algo.go L93, L112-153, L268-296
- K8-12 [確定] `--scheme` は default、path、history の3つ。README は path を「ファイルのパス向け」と書く。man は path を「加点をパスの区切りの後の文字にだけ与える。パスに空白を含むファイルが多いときは default より向く」と書き、`--tiebreak=pathname,length` も設定して、パスの末尾の要素での一致を優先する、と書く。
  - 出典: fzf@ed173e71 README.md L884-898、man/man1/fzf.1 L66-84
- K8-13 [確定] ソースで path が default から変えるのは4点。(1) 空白の後の境界の加点を 10 から 8 にする。(2) 区切りの文字を `/,:;|` から `/` だけにする（区切りが `/` でない OS では、その区切りと `/`）。(3) 文字列の先頭の前を、空白ではなく区切りの文字として扱う。(4) 同点のときの並べ方を「点、ファイル名の部分での一致、長さ」にする（default は「点、長さ」）。
  - 出典: fzf@ed173e71 src/algo/algo.go L148-155, L176-195、src/options.go L1336-1347
- K8-14 [確定] scheme を指定しないとき、入力が端末（TTY）で、組み込みの走査か `$FZF_DEFAULT_COMMAND` で一覧を作り、start のイベントに reload か transform を結んでいなければ path を選ぶ。それ以外は default を選ぶ。
  - 出典: fzf@ed173e71 man/man1/fzf.1 L96-100、src/options.go L3952-3969
- K8-15 [確定] README の Performance の節は、性能に効く指定として `--ansi`（最初の読み込みが遅くなる）、`--nth`（各行を区切るので遅くなる）、正規表現の `--delimiter`（文字列の区切りの方を勧める）、`--with-nth`（区切って組み直すので遅くなる）を挙げる。
  - 出典: fzf@ed173e71 README.md L900-912

### K9 snacks.nvim の files ソース

- K9-1 [確定] picker の `files` ソースの設定 `cmd` は `"fd"`、`"rg"`、`"find"` のどれかで、空なら自動で選ぶ（docs の型の注釈は "command to use. Leave empty to auto-detect"）。既定の設定は `finder = "files"`、`hidden = false`、`ignored = false`、`follow = false`、`supports_live = true`。
  - 出典: snacks@882c996c docs/picker.md L1074-1100
- K9-2 [確定] 自動で選ぶ順は fd（実行ファイルの名前は `fd` か `fdfind`）、rg、find。最初に実行できるとわかったものを使い、その結果を覚えておく。どれも無ければ "No supported finder found" と通知する。
  - 出典: snacks@882c996c lua/snacks/picker/source/files.lua L5-47
- K9-3 [確定] それぞれの既定の引数は、fd が `--type f --type l --color never -E .git`、rg が `--files --no-messages --color never -g !.git`、find が `. -type f -not -path */.git/*`。find の項目には `enabled = vim.fn.has("win-32") == 0` という条件が付いている。
  - 出典: snacks@882c996c lua/snacks/picker/source/files.lua L6-20
- K9-4 [確定] 設定に応じて引数を足す。`hidden` で `--hidden`（fd と rg。find は hidden でないときに `-not -path */.*` を足す）、`ignored` で `--no-ignore`（fd と rg）、`follow` で `-L`。`exclude`、`ft`（拡張子）、`dirs` も、コマンドごとの綴りで足す。コマンドの標準出力は、届いた塊ごとに改行で区切り、1行ができるたびに1項目として渡す。files ソースはその行をファイルのパスとして扱う（`item.file = item.text`）。
  - 出典: snacks@882c996c lua/snacks/picker/source/files.lua L55-151, L153-179、lua/snacks/picker/source/proc.lua L45, L95-152
- K9-5 [確定] live（打つたびにコマンドを走らせ直す）のときは、打った文字が `filter.search` に入り、files ソースはそれを fd ではパターンとして、rg では `--glob` の値として、find では `-name` の値として渡す。live でないときは、打った文字が `filter.pattern` に入り、照合器で絞る。入力を受けてから処理するまでの待ちは、live で 200 ms、そうでないとき 30 ms。files の既定の設定に `live` は無い。
  - 出典: snacks@882c996c lua/snacks/picker/core/input.lua L82-91、lua/snacks/picker/core/filter.lua L2-3、lua/snacks/picker/source/files.lua L112-128、docs/picker.md L72-77, L1091-1099

### K10 macOS の文字の欄の標準のキー割り当て

- K10-1 [確定] AppKit の標準のキー割り当てでは、Ctrl+N は `moveDown:`、Ctrl+P は `moveUp:`、Ctrl+F は `moveForward:`、Ctrl+B は `moveBackward:`、Ctrl+A は `moveToBeginningOfParagraph:`、Ctrl+E は `moveToEndOfParagraph:`。PageUp と PageDown は `scrollPageUp:` と `scrollPageDown:`、Home と End は `scrollToBeginningOfDocument:` と `scrollToEndOfDocument:`。
  - 出典: このマシン（macOS 27.2.1、ビルド 26B7131）の /System/Library/Frameworks/AppKit.framework/Resources/StandardKeyBinding.dict を `plutil -p` で読んだ
- K10-2 [推定] Tauri の窓（WKWebView）の中の文字の入力欄も、この割り当てに従う。
  - 根拠: WebKit は macOS で、打鍵を AppKit の割り当てで編集の命令に引き直す、という理解による。WebKit のソースは読んでおらず、Tauri の窓で試してもいない

## 見つからなかったもの

- IntelliJ IDEA のドキュメントに、2回押しの間隔の値が無い。探した場所は Search everywhere（HTML と Markdown 版）、Recent files and changes（HTML）、Configure keyboard shortcuts（Markdown 版）、Advanced Settings（Markdown 版）。検索語は "interval"、"delay"、"millis"、"ms"、"double"。当たったのは Contributors waiting timeout (ms) など、2回押しと関係の無い項目と、2回押しの割り当ての変え方と止め方だけ。値はソースで取った（K1-13）。
- IntelliJ IDEA のドキュメントの本文に、Search Everywhere のタブの名前を1か所に並べた一覧が無い。Search everywhere の Markdown 版を "tab" で検索すると、Actions、Text、All、Git のタブが別々の箇所で出るだけ。Files、Classes、Symbols のタブの名前は、Advanced Settings の並べ方と semantic search の設定の名前に出る。6つのタブが1か所に並ぶのは図だけ（K1-5）。
- Doom Emacs の本体の docs/ の6ファイル（appendix.org、contributing.org、examples.org、faq.org、getting_started.org、index.org）と、config/default の README.org に、`SPC .`、`SPC f f`、`SPC SPC` の説明が無い。検索語は "SPC ."、"SPC f f"、"SPC SPC"、"find-file"、"projectile-find-file"、"leader"。appendix.org の用語の欄は "leader key :: TODO"、config/default の README の Usage は "This module has no usage documentation yet."。説明は vertico モジュールの README とソース（+evil-bindings.el）で取った（K3-2、K3-3）。
- Doom Emacs の本体の README がキーの体系の出典として指す modules/config/default/+evil-bindings.el は、この版の本体のリポジトリに無い。本体のファイルの一覧で modules/ の下にあるのは modules/doom だけで、ほかのモジュールはサブモジュール sources/doom+（doomemacs/modules）にある。
- VS Code の Keyboard shortcuts のドキュメントに、修飾キーの2回押しの記述が無い。探した場所と検索語は K5-8 の出典のとおり。記述はリリースノート（1.54）で見つけた。見つけ方は、microsoft/vscode-docs を GitHub のコード検索で `"shift shift"` と `"ctrl ctrl"` で探し、どちらも当たったのが release-notes/v1_54.md だけだったこと。
- ripgrep の README に、メモリマップを自動で使う条件（パスが10個以下で、すべてファイル）と、macOS で使わないことが無い。README を "mmap" と "memory map" で検索して、当たったのは L198-201 の一般の説明だけ。ソースで取った（K7-8、K7-9）。
- fd の README の速さの比べに、計測した機械の仕様（CPU、ディスク、OS）が無い（K6-9）。
