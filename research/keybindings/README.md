# keybindings — キーの割り当てのために調べた事実

キーの割り当ての仕様（`docs/spec/features/keybindings.md`）のために、2026-12-06 に一次資料と実機から集めた事実。
**方針と推奨は持たない。** 仕様がどの事実をどう使ったかは、仕様の名簿の表の「出どころ」の列と判断ログに書く。

## ファイル

ID の頭の文字は、ファイルを表す。

- `os-guidelines.md`（U）: macOS・Windows・GNOME・KDE の公式の文書が標準とするキーと、OS 全体が使うキー。
  Windows の WebView2 と Linux の WebKitGTK・GTK 3 の文書とソースのうち、キーを先に取るもの
- `tauri-and-webviews.md`（V）: Tauri・wry・tao・muda のソースが、メニューのキーとページの keydown をどう渡すか。
  macOS で使い捨ての試作を動かして確かめた順と終わり方（V2）、macOS のアプリのメニューの語とキー（V6）
- `other-apps.md`（X）: 将棋の GUI（ShogiHome・ShogiGUI・将棋所・Kifu for Windows / Mac）とチェスの GUI（En Croissant・lichess）の既定のキーと、変えられるか

VS Code のキーの割り当て、KeyboardEvent と日本語入力、修飾キーの2回押しは、先にある `research/file-search/` の `vscode.md`（A5）、
`web-standards.md`（W5）、`keys-and-scanning.md`（K5・K10）が持つ。ここでは取り直していない。

## 調べ方

- 等級は `research/README.md` の語彙（[確定]・[推定]・[未確認]・[反証]・[判定不能]）で書いた。無いことを書いた所には、探した場所と検索語を添えた
- 版（コミットの SHA か取得日）と、ライセンスと著作権の表記は、各ファイルの「版」の節か、事実ごとの出典の行にある
- 本文は事実を日本語で書き直したもの。逐語の引用は短い句に限り、GPL・AGPL のコード（En Croissant、lichess）は載せず、パスと事実だけを書いた
- V2 と V6 は、作者の手元の macOS 27.2.1 で取った。試作はリポジトリに入れていない。Windows と Linux の実機は無く、文書とソースだけで書いた。
  実機で確かめる項目は、仕様の「未確認の項目」にある

## 引用元のライセンスと著作権者

本文は事実を日本語で書き直したもので、逐語の引用は短い句（英語の原文のまま）に限った。コードは載せていない。
版と、ここに書いたライセンスを確かめた所は、各ファイルの「版」の節にある。

- Apple（HIG の2頁、サポートの 102650、Mac ユーザガイドと日本語入力のガイドの頁）: 表記は "Copyright © 2026 Apple Inc. All rights reserved." だけで、ライセンスの表記は無い
- Microsoft: Learn の頁と WebView2 の Win32 の参照・解説は、公開のリポジトリのライセンスが CC-BY-4.0。
  Microsoft サポートの頁、Learn の旧版の2頁、WebView2 の .NET の参照は、ライセンスを見ていない
- GNOME: HIG のリポジトリに LICENSE のファイルは無い。GNOME Help は CC BY-SA 3.0。gsettings-desktop-schemas は LGPL 2.1
- KDE: HIG は CC-BY-SA-4.0。KStandardShortcut の API の頁にライセンスの表記は無い。KConfig のソースは LGPL-2.0-or-later
- GTK 3 の文書は LGPL-2.1-or-later、ソースは LGPL の version 2 以降。WebKitGTK の文書は "BSD, LGPL-2.1"
- Tauri 2.12.7・tauri-runtime-wry・tauri-utils・wry・muda は Apache-2.0 OR MIT、tao は Apache-2.0。tauri-plugin-prevent-default は MIT
- ShogiHome は MIT（Copyright (c) 2022 Kubo Ryosuke）。ShogiHome が使う @github/hotkey と Electron は MIT。開発者の記事と Wiki はライセンスを見ていない
- En Croissant は GPL-3.0、lichess の lila は AGPL-3.0（コードを載せず、パスと事実だけを書いた）。lila のキーの部品は、Mousetrap（Apache-2.0）を元にしたと冒頭に書く。En Croissant が使う react-hotkeys-hook・Mantine・jotai は MIT。
  En Croissant の公式ドキュメントはライセンスを見ていない
- ShogiGUI、将棋所、Kifu for Windows / Mac: ソースは公開されていない。ShogiGUI と将棋所の著作権は作者で、将棋所のサイトは商用目的の再配布を禁じている（`research/other-guis/README.md`）。
  Kifu for Windows / Mac はライセンスと著作権の表記を見ていない。どれも文面は識別に要る範囲で短く引いた
