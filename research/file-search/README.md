# file-search — 棋譜の検索と整理のために調べた事実

棋譜庫の検索と整理の案（`docs/proposals/file-search.md`。未採用）のために、2026-11-29 に一次資料から集めた事実。
**方針と推奨は持たない。** 案がどの事実をどう使ったかは、案の側に書く。

将棋の GUI の外のものを含む。コードを探す道具（VS Code、Neovim の picker、fd・ripgrep・fzf）、チェスの棋譜データベース、
Web の規格、人のファイルの探し方と整理の研究、命名の指針。

## ファイル

ID の頭の文字は、ファイルを表す。

- `vscode.md`（A）: VS Code の Quick Open・Command Palette・ファイル横断の検索・エクスプローラ・キー割り当て。応答時間の目安（NN/g の記事と web.dev の RAIL・INP）
- `pickers-and-chess-dbs.md`（B）: Neovim の telescope・snacks・fzf の構文・which-key と、En Croissant・Scid・lichess の棋譜の検索
- `organizing-and-naming.md`（C）: 人が自分のファイルをどう探し、どう整理するかの研究と、ファイル名とプログラムの名前の付け方の指針
- `web-standards.md`（W）: WAI-ARIA の Authoring Practices（combobox・listbox・dialog）、WAI-ARIA 1.2、UI Events のキーと変換のイベント、HTML の dialog 要素
- `keys-and-scanning.md`（K）: 修飾キーの2回押しと Space から始まるキーの並び（IntelliJ IDEA・Spacemacs・Doom Emacs・LazyVim・VS Code）、
  索引を作らずに探す道具（fd・ripgrep・fzf・snacks.nvim）、macOS の標準のキー割り当て

等級は `research/README.md` の語彙（[確定]・[推定]・[判定不能]）で書いた。無いことを書いた所には、探した場所と検索語を添えた。

## 引用元のライセンスと著作権者

本文は事実を日本語で書き直したもので、逐語の引用は短い句（英語の原文のまま）に限った。コードは載せていない。
版（コミットか取得日）は、各ファイルの「版」か「出典」の節にある。

- VS Code: microsoft/vscode（MIT）と、文書の microsoft/vscode-docs（文書は CC BY 3.0 US、コードは MIT）
- telescope.nvim・telescope-fzf-native.nvim・telescope-frecency.nvim・fzf（いずれも MIT）、snacks.nvim・which-key.nvim（いずれも Apache-2.0）。
  Neovim は LICENSE のファイルを開いていない
- En Croissant と aix（GPL-3.0）、Scid（README に GPL と書く）、lichess の lila（AGPL-3.0）。この3つはコードを載せず、パスと事実だけを書いた
- IntelliJ IDEA: 文書（https://www.jetbrains.com/help/idea/ 。ライセンスは見ていない）と JetBrains/intellij-community（読んだファイルの先頭の表記は Apache 2.0）
- Spacemacs（GPL-3.0）、Doom Emacs の本体とモジュール（MIT）、LazyVim の本体（Apache-2.0）。LazyVim の文書のリポジトリに LICENSE のファイルは無い
- fd（MIT OR Apache-2.0）、ripgrep（Unlicense OR MIT）、ripgrep の作者の記事（UNLICENSE と MIT）
- W3C の文書（APG、WAI-ARIA、UI Events）、WHATWG の HTML Standard、MDN、NN/g と web.dev の記事。ライセンスは開いて確かめていない
- 論文と命名の指針: 著者と出典は `organizing-and-naming.md` の「出典」。Jenny Bryan の資料は CC BY 4.0。ほかのライセンスは確かめていない
- macOS の `StandardKeyBinding.dict`（Apple）: 手元のファイルを読み、割り当ての名前だけを書いた
