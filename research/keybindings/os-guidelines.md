# OS とウェブビューの標準のキーの事実（取得日 2026-12-06）

アプリの既定のキーを決める下調べとして、macOS、Windows、Linux（GNOME と KDE）の公式の文書が標準とするキーと、アプリより先に OS やウェブビュー（Windows の WebView2、Linux の WebKitGTK と GTK 3）が取るキーを、一次資料から集めた。方針と推奨は書かない。

ほかの調べと重ねないため、次の3つはここに書かない。VS Code のキー割り当て（`research/file-search/vscode.md` の A5）、macOS の文字の欄の標準のキー割り当て（`research/file-search/keys-and-scanning.md` の K10）、KeyboardEvent と日本語入力（`research/file-search/web-standards.md` の W5）。macOS のウェブビュー（WKWebView）が先に取るキーは調べていない。Tauri、wry、tao、muda のソースは読んでいない。

等級の意味: [確定] は一次資料（公式の文書の頁、ソース）を開いて確認したもの。[推定] は状況証拠から推したもので、何から推したかを出典の行に書く。[判定不能] は探しても決着しなかったもので、探した場所と検索語を出典の行に書く。

出典の書き方: ウェブの頁は URL、節の名前、取得日で書く。ソースは「owner/repo@SHA の先頭8文字、パス、行番号（L）」で書き、行番号はその版のファイルの行。GNOME のソースは gitlab.gnome.org、KDE のソースは invent.kde.org にあり、GitHub ではない。頁は HTML を取ってきて本文を読んだ（Apple の HIG は同じ内容の DocC の JSON で読み、GNOME と KDE の HIG は元の文書のファイルも読んだ）。要約の道具は使っていない。キーの書き方は各文書の表記に合わせた（Apple は Command-Q、Microsoft と GNOME は Ctrl+Q）。英語の短い句は原文のまま引いた。

## 版

- Apple の HIG「Keyboards」 https://developer.apple.com/design/human-interface-guidelines/keyboards 。取得 2026-12-06。本文は DocC の JSON（https://developer.apple.com/tutorials/data/design/human-interface-guidelines/keyboards.json）で読んだ。頁の変更履歴（Change log）の最新は June 9, 2025、HTML の Last-Modified は 2026-12-04。JSON に "Copyright © 2026 Apple Inc. All rights reserved." とあり、ライセンスの表記は無い
- Apple の HIG「The menu bar」 https://developer.apple.com/design/human-interface-guidelines/the-menu-bar 。取得 2026-12-06。同じく DocC の JSON（…/the-menu-bar.json）で読んだ。変更履歴の最新は June 9, 2025。著作権の表記は上と同じ
- Apple サポート「Mac keyboard shortcuts」 https://support.apple.com/en-us/102650 。取得 2026-12-06。頁の Published Date は September 14, 2026、Last-Modified は 2026-12-04。表記は "Copyright © 2026 Apple Inc. All rights reserved." で、ライセンスの表記は無い
- Apple の Mac User Guide の6頁（頁の os_version は "macOS 27 Golden Gate, 27"）。取得 2026-12-06、Last-Modified はどれも 2026-12-04、著作権の表記は上と同じ
  - 「Write in another language on Mac」 https://support.apple.com/guide/mac-help/write-in-another-language-on-mac-mchlp1406/mac
  - 「Change a conflicting keyboard shortcut on Mac」 https://support.apple.com/guide/mac-help/change-a-conflicting-keyboard-shortcut-on-mac-mchlp2864/mac
  - 「Create keyboard shortcuts for apps on Mac」 https://support.apple.com/guide/mac-help/create-keyboard-shortcuts-for-apps-mchlp2271/mac
  - 「Mac window tiling icons & keyboard shortcuts」 https://support.apple.com/guide/mac-help/mac-window-tiling-icons-keyboard-shortcuts-mchl9674d0b0/mac
  - 「Work in multiple spaces on Mac」 https://support.apple.com/guide/mac-help/work-in-multiple-spaces-mh14112/mac
  - 「View open windows and spaces in Mission Control on Mac」 https://support.apple.com/guide/mac-help/view-open-windows-spaces-mission-control-mh35798/mac
- Apple の Japanese Input Method User Guide の2頁（頁の product_version は "japanese-input-method, 6.3"、os_version は "macOS 27 Golden Gate, 27"）。取得 2026-12-06、Last-Modified は 2026-12-04、著作権の表記は上と同じ
  - 「Keyboard shortcuts for Japanese conversions on Mac」 https://support.apple.com/guide/japanese-input-method/keyboard-shortcuts-jpim10263/mac
  - 「Switch to a Japanese input source on Mac」 https://support.apple.com/guide/japanese-input-method/switch-the-input-source-jpimf6ffb247/mac
- Microsoft サポート「Keyboard shortcuts in Windows」 https://support.microsoft.com/en-us/accessibility/windows/keyboard-shortcuts-in-windows （https://support.microsoft.com/en-us/windows/keyboard-shortcuts-in-windows-dcc61a57-8ff0-cffe-9796-cb9706c75eec から転送される）。取得 2026-12-06。頁の ms.date は 12/01/2026。Windows 11 と Windows 10 のタブがあり、断りの無いものは Windows 11 のタブ。ライセンスの表記は見ていない
- Microsoft サポート「Microsoft Japanese IME」 https://support.microsoft.com/en-us/windows/microsoft-japanese-ime-da40471d-6b91-4042-ae8b-713a96476916 （頁の canonical は https://support.microsoft.com/en-us/windows/hardware/input-devices/microsoft-japanese-ime）。取得 2026-12-06。ms.date は 06/04/2026、updated_at は 2026-11-26。ライセンスの表記は見ていない
- Microsoft Learn「Keyboard accelerators」 https://learn.microsoft.com/en-us/windows/apps/develop/input/keyboard-accelerators （ms.date 2026-08-28）と「Keyboard interactions」 https://learn.microsoft.com/en-us/windows/apps/develop/input/keyboard-interactions （ms.date 2026-11-10）。取得 2026-12-06。頁の meta が指す元の文書は非公開の windows-dev-docs-pr にあり、公開のリポジトリ MicrosoftDocs/windows-dev-docs の GitHub API のライセンスの判定は CC-BY-4.0
- Microsoft Learn「Access keys」 https://learn.microsoft.com/en-us/windows/apps/develop/input/access-keys （ms.date 2024-06-11）。取得 2026-12-06。「見つからなかったもの」の検索にだけ使った
- Microsoft Learn の UX ガイド「Keyboard」 https://learn.microsoft.com/en-us/windows/win32/uxguide/inter-keyboard 。取得 2026-12-06。ms.date は 2020-10-20、updated_at は 2025-05-12。冒頭に、Windows 7 のために作り、新しい Windows に合わせて更新していないという注がある。公開のリポジトリ MicrosoftDocs/win32 の判定は CC-BY-4.0
- Microsoft Learn の旧版（previous versions）の2頁。取得 2026-12-06、ライセンスは見ていない
  - 「Keyboard Interface Summary」 https://learn.microsoft.com/en-us/previous-versions/ms997427(v=msdn.10) 。ms.date は 2006-06-30
  - 「Guidelines for Keyboard User Interface Design」 https://learn.microsoft.com/en-us/previous-versions/windows/desktop/dnacc/guidelines-for-keyboard-user-interface-design 。本文の日付は April 2002、ms.date は 2018-05-31
- Microsoft Writing Style Guide「Keys and keyboard shortcuts」 https://learn.microsoft.com/en-us/style-guide/a-z-word-list-term-collections/term-collections/keys-keyboard-shortcuts （ms.date 2026-10-30）と「Formatting text in instructions」 https://learn.microsoft.com/en-us/style-guide/procedures-instructions/formatting-text-in-instructions （ms.date 2026-03-10）。取得 2026-12-06。公開のリポジトリ MicrosoftDocs/microsoft-style-guide の判定は CC-BY-4.0
- WebView2 の Win32 の参照の5頁。取得 2026-12-06。版は URL の view=webview2-1.0.4314.35、ms.date は 2026-10-19、updated_at は 2026-11-22。どの頁も冒頭に "This reference is no longer being maintained" とあり、最新の参照として「WebView2 API Reference」（https://learn.microsoft.com/en-us/microsoft-edge/webview2/webview2-api-reference）を指す。公開のリポジトリ MicrosoftDocs/webview2-win32-reference の判定は CC-BY-4.0
  - https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2settings3?view=webview2-1.0.4314.35
  - https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2settings?view=webview2-1.0.4314.35
  - https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2controller?view=webview2-1.0.4314.35
  - https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2acceleratorkeypressedeventargs?view=webview2-1.0.4314.35
  - https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2acceleratorkeypressedeventargs2?view=webview2-1.0.4314.35
- WebView2 の .NET の参照の2頁。取得 2026-12-06。版は view=webview2-dotnet-1.0.4314.35、updated_at は 2026-11-21。頁の meta が指すリポジトリ MicrosoftDocs/webview2-dotnet は GitHub で見つからず（404）、ライセンスは見ていない
  - https://learn.microsoft.com/en-us/dotnet/api/microsoft.web.webview2.core.corewebview2settings.arebrowseracceleratorkeysenabled?view=webview2-dotnet-1.0.4314.35
  - https://learn.microsoft.com/en-us/dotnet/api/microsoft.web.webview2.core.corewebview2acceleratorkeypressedeventargs.isbrowseracceleratorkeyenabled?view=webview2-dotnet-1.0.4314.35
- WebView2 の解説の2頁。取得 2026-12-06。公開のリポジトリ MicrosoftDocs/edge-developer の判定は CC-BY-4.0
  - 「Debug WebView2 apps with Microsoft Edge DevTools」 https://learn.microsoft.com/en-us/microsoft-edge/webview2/how-to/debug-devtools （ms.date 2025-02-21）
  - 「Overview of WebView2 APIs」 https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/overview-features-apis （ms.date 2025-08-11）
- GNOME の HIG の公開頁「Standard Keyboard Shortcuts」 https://developer.gnome.org/hig/reference/keyboard.html と「Keyboard」 https://developer.gnome.org/hig/guidelines/keyboard.html 。取得 2026-12-06、Last-Modified は 2026-06-21。元の文書は gitlab.gnome.org の Teams/Websites/developer.gnome.org-hig、main の 97028eac37922e787cad5796215f7e986451883a（2026-06-20）。source/ の下の .rst を 55 ファイル取った。リポジトリの直下にライセンスのファイルは無く、COPYING.md はファイルごとの著者を並べるだけ
- GNOME Help の5頁。https://help.gnome.org/gnome-help/ の下の shell-keyboard-shortcuts.html「Useful keyboard shortcuts」、keyboard-shortcuts-set.html「Set keyboard shortcuts」、keyboard-layouts.html「Use alternative keyboard layouts」、shell-workspaces-switch.html「Switch between workspaces」、shell-windows-switching.html「Switch between windows」。取得 2026-12-06、Last-Modified は 2026-12-05。頁の編集のリンクが指すのは gnome-user-docs の gnome-51 のブランチ。頁の表記は "Creative Commons Attribution-ShareAlike 3.0 Unported License"
- GNOME の gsettings-desktop-schemas: gitlab.gnome.org の GNOME/gsettings-desktop-schemas、タグ 51.0 の 1db238b6a349ea7fae6f1c0713afe04d1bb7ea5c（2026-09-13）。COPYING は GNU LGPL 2.1
- KDE の HIG の公開頁 https://develop.kde.org/hig/powerful_when_needed/ と https://develop.kde.org/hig/layout_and_nav/ 。取得 2026-12-06、Last-Modified は 2026-12-05、頁の末尾の表記は "© 2026 The KDE Community CC-BY-SA-4.0"。元の文書は invent.kde.org の documentation/develop-kde-org、d211c6bb7f6f85579edf1794b54ab2b6f048a647（2026-11-29）。LICENSES/ に CC-BY-SA-4.0.txt と GPL-3.0-or-later.txt がある。目次 https://develop.kde.org/hig/ 、https://develop.kde.org/hig/getting_input/ 、https://develop.kde.org/hig/accessibility/ と、同じ版の content/hig/text_and_labels.md も開き、「見つからなかったもの」の検索にだけ使った
- KDE の KStandardShortcut の API の文書 https://api.kde.org/kstandardshortcut.html （頁の題は "KStandardShortcut Namespace | KConfig"）。取得 2026-12-06、Last-Modified は 2026-12-05。頁に Frameworks の版とライセンスの表記は見当たらない
- KDE の KConfig のソース: invent.kde.org の frameworks/kconfig、タグ v6.32.0 の c6cda9a6f2fe27d944c50a452a05f5211886d51b（2026-11-07）。src/gui/kstandardshortcut.cpp の先頭の表記は "SPDX-License-Identifier: LGPL-2.0-or-later"
- GTK 3 の文書 https://docs.gtk.org/gtk3/ （API Version 3.0、Library Version 3.24。索引の頁の License は LGPL-2.1-or-later）。取得 2026-12-06、Last-Modified は 2026-12-05。読んだ頁は property.Settings.gtk-menu-bar-accel.html、property.Settings.gtk-enable-accels.html、signal.Window.enable-debugging.html、method.Window.activate_key.html、method.Window.propagate_key_event.html、signal.Widget.popup-menu.html、running.html
- GTK のソース: gitlab.gnome.org の GNOME/gtk、タグ 3.24.52 の 6a0b360d473f7c546314738c0c8dd9829eb9d3c2（2026-03-22）。gtk/gtkwindow.c、gtk/gtkwidget.c、gtk/org.gtk.Settings.Debug.gschema.xml を読んだ。C のファイルの先頭の表記は GNU LGPL の version 2 以降
- WebKitGTK の API 4.1（GTK 3 向け）の文書 https://webkitgtk.org/reference/webkit2gtk/stable/ 。Library Version は 2.42.5 で、一覧 https://webkitgtk.org/reference/webkit2gtk/ の最新もこの版（日付 2024-02-05）。HTML の一式 https://webkitgtk.org/reference/webkit2gtk/webkit2gtk-html-2.42.5.tar.gz （HTML 1195 ファイル）を取って検索した。索引の頁の License は "BSD, LGPL-2.1"。取得 2026-12-06
- WebKitGTK の API 6.0（GTK 4 向け）の文書の一式 https://webkitgtk.org/reference/webkitgtk/webkitgtk-html-2.54.4.tar.gz （一覧 https://webkitgtk.org/reference/webkitgtk/ での日付は 2026-12-02、HTML 1191 ファイル）。一覧には同じ日付の 2.55.1 もあるが、2.54 の系列の最新の 2.54.4 を取った。License の表記は 4.1 と同じ。取得 2026-12-06

## 事実

### U1 macOS

- U1-1 [確定] HIG の Keyboards は "Respect standard keyboard shortcuts" と書く。よく使う独自の操作には、別の操作で知られた標準のキーを使い直すより、独自のキーを作るよう勧める。
  - 出典: https://developer.apple.com/design/human-interface-guidelines/keyboards「Best practices」（2026-12-06 取得）
- U1-2 [確定] 同じ頁は、標準のキーを独自の操作に使い直さない（"don't repurpose standard keyboard shortcuts for custom actions"）と書き、標準のキーの定義を変えるのは、その操作がアプリで意味を持たないときに限って考える、とする。例は、文字の編集が無いアプリが、斜体の Command-I を Get Info に使うこと。
  - 出典: https://developer.apple.com/design/human-interface-guidelines/keyboards「Standard keyboard shortcuts」の冒頭の段落（2026-12-06 取得）
- U1-3 [確定] 同じ節の表のアプリと書類の操作: Command-Comma は "Open the app's settings window"、Command-N は新しい書類、Command-O は開く書類を選ぶダイアログ、Command-W は作業中の窓を閉じる（Shift-Command-W はファイルとその窓、Option-Command-W はアプリの全部の窓）、Command-Q はアプリの終了、Command-S は保存、Command-P は印刷のダイアログ。
  - 出典: https://developer.apple.com/design/human-interface-guidelines/keyboards「Standard keyboard shortcuts」の表の Comma、N、O、W、Q、S、P の行（2026-12-06 取得）
- U1-4 [確定] 同じ表の編集と検索: Command-Z は取り消し、Shift-Command-Z はやり直し、Command-X は切り取り、Command-C はコピー、Command-V は貼り付け、Command-A は全選択（Shift-Command-A は選択の解除）。検索は Command-F が Find の窓、Option-Command-F が検索欄へ移る、Command-G と Shift-Command-G が次と前、Command-E が選択を検索に使う。
  - 出典: https://developer.apple.com/design/human-interface-guidelines/keyboards「Standard keyboard shortcuts」の表の Z、X、C、V、A、F、G、E の行（2026-12-06 取得）
- U1-5 [確定] 同じ表の窓とアプリ: Control-Command-F は "Enter full screen"、Command-M は窓を Dock へしまう（Option-Command-M はアプリの全部の窓）、Command-H はアプリの窓を隠す（Option-Command-H はほかのアプリを隠す）、Command-Question mark は "Open the app's Help menu"、Command-Grave accent（`）は最前のアプリの次の窓（Shift を足すと前の窓）。Esc と Command-Period は操作の取り消し。
  - 出典: https://developer.apple.com/design/human-interface-guidelines/keyboards「Standard keyboard shortcuts」の表の F、M、H、Question mark、Grave accent、Esc、Period の行（2026-12-06 取得）
- U1-6 [確定] 同じ表にはシステムが使うキーも並ぶ。Command-Space は Spotlight、Option-Command-Space は Spotlight の結果の窓、Control-Command-Space は特殊文字の窓、Command-Tab と Shift-Command-Tab はアプリの切り替え、Option-Command-Esc は強制終了のダイアログ、Shift-Command-3 と Shift-Command-4 は画面の取り込み（Control を足すとクリップボードへ）、Shift-Command-Q はログアウト。
  - 出典: https://developer.apple.com/design/human-interface-guidelines/keyboards「Standard keyboard shortcuts」の表の Space、Tab、Esc、3、4、Q の行（2026-12-06 取得）
- U1-7 [確定] 同じ表の F キー: Control-F1 はフルキーボードアクセスの切り替え、Control-F2 から Control-F6 はメニューバー、Dock、窓、ツールバー、パネルへのフォーカスの移動、Control-F7 は窓とダイアログでのキーボードの操作のモードを一時的に上書きする。Command-F5 は VoiceOver の切り替え。修飾キーの無い F8、F9、F10 は "Varies"、F11 は "Show desktop"、F12 は "Hide or display Dashboard"。
  - 出典: https://developer.apple.com/design/human-interface-guidelines/keyboards「Standard keyboard shortcuts」の表の F1〜F12 の行（2026-12-06 取得）
- U1-8 [確定] 同じ表の矢印と Tab: Control と矢印（上下左右の4つ）は、表などのビューの中で、ほかの値やセルへフォーカスを移す。Command-Right arrow と Command-Left arrow はキーボードの配列を、ラテン文字（Roman script）の今の配列と、システムの文字（system script）の今の配列へ切り替える。Shift-Tab はコントロールを逆に辿り、Control-Tab はダイアログの次のコントロールのまとまりか次の表へ（Tab が表の次のセルへ動くとき）、Control-Shift-Tab は前のまとまりへフォーカスを移す。
  - 出典: https://developer.apple.com/design/human-interface-guidelines/keyboards「Standard keyboard shortcuts」の表の Tab、Right arrow、Left arrow、Up arrow、Down arrow の行（2026-12-06 取得）
- U1-9 [確定] 同じ節の2つ目の表は、言語や入力方式のためのキー（表の前の段落は、メニューのコマンドに直接は対応しないと書く）。Control-Space は今と直前の入力ソースの切り替え、Control-Option-Space は一覧の次の入力ソース、[修飾キー]-Command-Space は "Varies"。
  - 出典: https://developer.apple.com/design/human-interface-guidelines/keyboards「Standard keyboard shortcuts」の2つ目の表と、その前の段落（2026-12-06 取得）
- U1-10 [確定] 同じ表のハイフンとイコールの行は、選択の大きさ（Command-Hyphen で小さく、Shift-Command-Equal sign で大きく）と、画面の拡大が有効なときの画面のズーム（Option-Command-Hyphen と Option-Command-Equal sign）。表に Command-0 と Command-R の行は無い（探し方は「見つからなかったもの」）。
  - 出典: https://developer.apple.com/design/human-interface-guidelines/keyboards「Standard keyboard shortcuts」の表の Hyphen、Equal sign の行（2026-12-06 取得）
- U1-11 [確定] 独自のキーの修飾キー: Command を主に、Shift を関係する操作を補う2つ目に、Option はあまり使わない操作に控えめに使う。Control は "Avoid using the Control key as a modifier" で、理由はフォーカスの移動や画面の取り込みなど、システム全体の機能が Control を多く使うこと。
  - 出典: https://developer.apple.com/design/human-interface-guidelines/keyboards「Custom keyboard shortcuts」の修飾キーの表（2026-12-06 取得）
- U1-12 [確定] 複数の修飾キーは "Control, Option, Shift, Command" の順に並べる。2つの文字が刻まれたキーの上の文字には Shift を足して書かない（例: Help は Command-Question mark で、Shift-Command-Slash ではない）。
  - 出典: https://developer.apple.com/design/human-interface-guidelines/keyboards「Custom keyboard shortcuts」の "List modifier keys in the correct order" と "Avoid adding Shift…" の段落（2026-12-06 取得）
- U1-13 [確定] 同じ節は、システムがキーをつないだキーボードに合わせて置き換え、右から左の配置では左右を入れ替えると書き、無関係の操作のために既存のキーへ修飾キーを足さない（例: Shift-Command-Z を取り消しと無関係に使わない）と書く。囲みの tip は、言語によっては文字を打つのに修飾キーが要る（フランス語のキーボードでは Option-5 で "{"）ので、Command 以外の修飾キーは英字とだけ組むよう書く。
  - 出典: https://developer.apple.com/design/human-interface-guidelines/keyboards「Custom keyboard shortcuts」の "Let the system localize and mirror…" と "Avoid creating a new shortcut by adding a modifier…" の段落、同じ節の tip（2026-12-06 取得）
- U1-14 [確定] HIG の The menu bar は、標準のメニューの項目を入れたら、その項目に決まっているキーにも対応する、と書く。この頁のメニューの項目の表にキーの列は無い（列は Menu item、Action、Guidance）。
  - 出典: https://developer.apple.com/design/human-interface-guidelines/the-menu-bar「Best practices」、「App menu」〜「Help menu」の表（2026-12-06 取得）
- U1-15 [確定] アプリのメニューの項目は、About YourAppName、"Settings…"（アプリの設定の窓を開く。書類ごとの設定は File メニューへ）、アプリに固有の項目（任意。アプリ全体の設定や構成の操作で、Settings の後の同じまとまりに置く）、Services、Hide YourAppName、Hide Others、Show All、Quit YourAppName（Option を押すと Quit and Keep Windows に変わる）の順。Services、Hide YourAppName、Hide Others、Show All には "(macOS only)" と付く。
  - 出典: https://developer.apple.com/design/human-interface-guidelines/the-menu-bar「App menu」の表（2026-12-06 取得）
- U1-16 [確定] View メニューは、全画面にしか対応しないアプリでも Enter/Exit Full Screen だけを入れて置く、と書く。Window メニューは窓が1つでも置いて Minimize と Zoom を入れ（フルキーボードアクセスの人がキーで使えるように）、Zoom を全画面の出入りに使わない、と書く。
  - 出典: https://developer.apple.com/design/human-interface-guidelines/the-menu-bar「View menu」「Window menu」（2026-12-06 取得）
- U1-17 [確定] Window メニューは窓を閉じる手段を持たず、窓を閉じるのは File メニューの Close だと書く。Help メニューの "YourAppName Help" は Help Book の形の文書を Help Viewer で開き、その形なら macOS が Help メニューの先頭に検索欄を足す。
  - 出典: https://developer.apple.com/design/human-interface-guidelines/the-menu-bar「File menu」「Window menu」「Help menu」（2026-12-06 取得）
- U1-18 [確定] Apple サポートの一覧の共通のキーのうち、Command-X、C、V、Z、Shift-Command-Z、A、F、G、H、M、O、P、Q、S、W は、HIG の表と同じ操作として載る（Command-O には選んだ項目を開く、Command-F には書類の中の項目を探す、という説明が加わる）。違うのは Command-T で、一覧では "Open a new tab"（HIG の表ではフォントの窓）。Control-Command-F は、アプリが対応していれば（"if supported by the app"）全画面を使う・やめる、Command-Comma は "Open settings (preferences) for the front app"。
  - 出典: https://support.apple.com/en-us/102650「Cut, copy, paste, and other common shortcuts」（2026-12-06 取得）
- U1-19 [確定] 同じ節のシステムのキー: Option-Command-Esc で強制終了、Command-Space で Spotlight（"In some versions of macOS" では、複数の入力ソースを使うとこのキーが入力ソースの切り替えになる、と注がある）、Control-Command-Space か Fn-E で文字ビューア、Command-Tab でアプリの切り替え、Shift-Command-5、3、4 で画面の取り込み。Command-Grave accent（`）はアプリの窓の切り替えで、キーは一般に Tab の上、1 の左にある。
  - 出典: https://support.apple.com/en-us/102650「Cut, copy, paste, and other common shortcuts」（2026-12-06 取得）
- U1-20 [確定] 「Finder and system shortcuts」: Command-R はカレンダーや Safari など一部のアプリで更新か再読み込み。Control-Up Arrow で Mission Control、Control-Down Arrow で前面のアプリの全部の窓、Command-Mission Control か Fn-H か Fn-F11 でデスクトップを出し、Control-Space と Control-Option-Space で前と次の入力ソースを選ぶ。Command を2回押すと Type to Siri（Siri Classic）、macOS 27 Golden Gate 以降で Siri AI（Beta）が有効なら Shift-Command-6 と Shift-Command-Space も Siri に使う。
  - 出典: https://support.apple.com/en-us/102650「Finder and system shortcuts」（2026-12-06 取得）
- U1-21 [確定] Control-Up Arrow の意味は2つの文書で違う。HIG の表は表の中のほかの値やセルへフォーカスを移すと書き、Apple サポートの一覧は Mission Control を開くと書く。
  - 出典: https://developer.apple.com/design/human-interface-guidelines/keyboards「Standard keyboard shortcuts」の表の Up arrow の行、https://support.apple.com/en-us/102650「Finder and system shortcuts」（2026-12-06 取得）
- U1-22 [確定] 多くの Apple のキーボードの最上段のキーは、Fn（か Globe）と一緒に押したときに F1、F2… として働く。Windows 用のキーボードでは、Option の代わりに Alt、Command の代わりに Ctrl か Windows のロゴのキーを押す。
  - 出典: https://support.apple.com/en-us/102650「Using keyboard shortcuts」（2026-12-06 取得）
- U1-23 [確定] Fn-Up Arrow と Fn-Down Arrow は Page Up と Page Down（1頁の送り）、Fn-Left Arrow と Fn-Right Arrow は Home と End（書類の先頭と末尾へ）。Shift-Command-Question mark は Help メニューを開く。
  - 出典: https://support.apple.com/en-us/102650「Text-editing shortcuts」（2026-12-06 取得）
- U1-24 [確定] Control-F2 から Control-F6 と Control-F8（Fn を足す形もある）は、メニューバー、Dock、窓、ツールバー、浮いた窓、メニューバーの状態のメニューへフォーカスを移し、Control-F7 は Tab で移る先（全部のコントロールか、文字の欄と一覧だけか）を切り替える。一部は System Settings の Keyboard Shortcuts で有効にしてから使う。Tab と Shift-Tab は次と前のコントロール、Control-Tab は文字の欄にいるときの次のコントロール、矢印は一覧やタブのまとまりやメニューの隣の項目、Control と矢印は文字の欄の隣のコントロールへ移る。
  - 出典: https://support.apple.com/en-us/102650「Accessibility shortcuts」の「Keyboard focus shortcuts」（2026-12-06 取得）
- U1-25 [確定] Mission Control の頁: Control-Up Arrow（か Mission Control のキー）で Mission Control に入る・出る、Control-Down Arrow で今のアプリの全部の窓、Command-Mission Control で窓をよけてデスクトップを出す。これらのキーは Keyboard の設定で変えられる、と書く。
  - 出典: https://support.apple.com/guide/mac-help/view-open-windows-spaces-mission-control-mh35798/mac「Enter or leave Mission Control」「Show or move all open windows」（2026-12-06 取得）
- U1-26 [確定] Control と Right Arrow か Left Arrow で、操作スペース（Spaces）を移る。
  - 出典: https://support.apple.com/guide/mac-help/work-in-multiple-spaces-mh14112/mac「Move between spaces」（2026-12-06 取得）
- U1-27 [確定] 窓のタイル表示: Fn-Control-F で窓をデスクトップいっぱいに、Fn-Control-C で中央に、Fn-Control と矢印で左右上下の半分に、Fn-Control-R でタイル表示の前の大きさに戻す。Fn-Control-Shift と矢印、Fn-Control-Option-Shift と矢印で複数の窓を並べる。
  - 出典: https://support.apple.com/guide/mac-help/mac-window-tiling-icons-keyboard-shortcuts-mchl9674d0b0/mac「Move and resize the active window」「Move and arrange multiple windows」（2026-12-06 取得）
- U1-28 [確定] 入力ソースは、Control-Space で直前のもの、Control-Option-Space で入力メニューの次のものを選ぶ。設定によっては、Caps Lock（ラテン文字と非ラテン文字の入力ソースの切り替え）や Fn か Globe のキーでも切り替える。
  - 出典: https://support.apple.com/guide/mac-help/write-in-another-language-on-mac-mchlp1406/mac「Switch between languages when writing」、https://support.apple.com/guide/japanese-input-method/switch-the-input-source-jpimf6ffb247/mac「Switch to a Japanese input source」（2026-12-06 取得）
- U1-29 [確定] 日本語の入力モード: Control-Shift-J か Option-Shift-Z でひらがな（Hiragana）、Control-Shift-K か Option-Shift-X でカタカナ（Katakana）、Control-Shift-L で全角英字（Full-width Romaji）、Control-Shift-Semicolon で半角カタカナ（Half-width Katakana）、Control-Shift-Apostrophe で英字（Romaji。JIS のキーボードでは Control-Shift-Semicolon か 英数 のキー）。JIS のキーボードでは かな のキーでもひらがなにする。カタカナ、全角英字、半角カタカナ、英字は、入力ソースの設定でそのモードを選んでいるときに使える。
  - 出典: https://support.apple.com/guide/japanese-input-method/switch-the-input-source-jpimf6ffb247/mac「Switch between Japanese input modes」（2026-12-06 取得）
- U1-30 [確定] 日本語の入力ソースで入力中の文字は、Control-J か F6 でひらがな、Control-K か F7 でカタカナ、Control-L か F9 で全角英字、Control-Semicolon か F8 と Control-Colon か F10 で英字に変える（Control-Semicolon と F8 は、設定で半角カタカナを選んでいると半角カタカナ）。ANSI のキーボードを選んでいるときは、Control-Apostrophe（'）でも英字に変える。F キーには Fn も要ることがある、と書く。
  - 出典: https://support.apple.com/guide/japanese-input-method/keyboard-shortcuts-jpim10263/mac「Convert from one input source to another」（2026-12-06 取得）
- U1-31 [確定] 同じキーがアプリによって違う動きをすることがある（例: Command-Space は Spotlight を開くが、ほかのアプリでは別の動きをするかもしれない）、と書く。System Settings の Keyboard の Keyboard Shortcuts では、衝突するキーに警告の印が付き、キーを変えられる。
  - 出典: https://support.apple.com/guide/mac-help/change-a-conflicting-keyboard-shortcut-on-mac-mchlp2864/mac 本文（2026-12-06 取得）
- U1-32 [確定] 利用者は、どのアプリのメニューのコマンドにもキーを割り当てられる（App Shortcuts。All Applications も選べる。一部のアプリは割り当てを許さない）。割り当てたキーがほかのコマンドかほかのアプリに既にあると、新しいキーは働かない、と書く。
  - 出典: https://support.apple.com/guide/mac-help/create-keyboard-shortcuts-for-apps-mchlp2271/mac 本文（2026-12-06 取得）
- U1-33 [判定不能] Command-Space、Control-Space、Control と矢印、画面の取り込み、Option-Command-Esc のようなシステム全体のキーが有効なとき、そのキーがアプリへ届くか（OS とアプリのどちらが先に取るか）。Apple の文書はこれらをシステムのキーとして並べ、衝突があり得ることと変え方を書くが、どちらが先かは書いていない。
  - 出典: 探した場所は https://developer.apple.com/design/human-interface-guidelines/keyboards と同じ所の the-menu-bar、https://support.apple.com/en-us/102650 、https://support.apple.com/guide/mac-help/ の下の、末尾が mchlp2864、mchlp2271、mh35798、mh14112、mchlp1406 の頁（URL の全体は「版」の節。2026-12-06 取得）。検索語は "conflict"、"precedence"、"override"、"reserved"、"takes priority"、"before"。当たったのは、"conflict" が U1-31 と U1-32 の文と 102650 の Command-Space の行の案内、"override" が HIG の Control-F7 の行、"reserved" が頁の末尾の著作権表示、"before" が The menu bar の Show Previous Tab の行と、102650 の VoiceOver の案内（VoiceOver を使うときは、一部のキーの前に、次に押すキーを VoiceOver に無視させる必要があるかもしれない）だけ
- U1-34 [確定] Apple サポートの一覧（102650）の「Text-editing shortcuts」は、文字の編集のキーとして、Control-H（左の1字を消す）、Control-D（右の1字を消す）、Control-K（選んだ文字か、段落の終わりまでを、そのアプリだけのクリップボードへ切り取る）、Control-Y（それを貼る）、Control-A（行か段落の先頭へ）、Control-E（行か段落の末尾へ）、Control-F（1字進む）、Control-B（1字戻る）、Control-L（カーソルか選んだ所を見える範囲の中央へ）、Control-P（1行上へ）、Control-N（1行下へ）、Control-O（カーソルの後に改行を入れる）、Control-T（カーソルの前後の字を入れ替える）を挙げる。同じ節は、Command と矢印（行と書類の先頭・末尾へ）、Option と矢印（語の単位で動く）、Option-Delete（左の語を消す）も挙げる。
  - 出典: https://support.apple.com/en-us/102650「Text-editing shortcuts」（2026-12-06 取得）

### U2 Windows

- U2-1 [確定] Microsoft サポートの Windows のキーの頁は、注で、一部のアプリはキーの動きを変えることがあり、この頁は Windows の既定のキーを並べる、と書く。
  - 出典: https://support.microsoft.com/en-us/accessibility/windows/keyboard-shortcuts-in-windows 冒頭の Note（2026-12-06 取得）
- U2-2 [確定] 文字の編集: Ctrl+A は全選択、Ctrl+C（か Ctrl+Insert）はコピー、Ctrl+X は切り取り、Ctrl+V（か Shift+Insert）は貼り付け、Ctrl+Z は取り消し、Ctrl+Y はやり直し、Ctrl+F は検索、Ctrl+H は検索と置換、Ctrl+Shift+V は書式なしの貼り付け。Home と End は行の先頭と末尾へ、Page Up と Page Down はカーソルを1頁動かす。
  - 出典: https://support.microsoft.com/en-us/accessibility/windows/keyboard-shortcuts-in-windows「Text editing keyboard shortcuts」（2026-12-06 取得）
- U2-3 [確定] 全般のキー: Alt+F4 は作業中の窓を閉じる（窓が無ければシャットダウンを尋ねる）、Alt+Spacebar は作業中の窓のコンテキストメニュー、Alt+Tab と Alt+Esc は窓の切り替え、Ctrl+Alt+Del はセキュリティの画面、Ctrl+Shift+Esc はタスクマネージャー、Ctrl+Esc はスタートメニュー、Ctrl+F4 は全画面で複数の書類を開くアプリで作業中の書類を閉じる。F5、Ctrl+R、Ctrl+F5 は更新、F6 は窓の中の要素を巡る、F10 は "Activate the menu bar in the active window"、PrtScn は画面の範囲の取り込み。
  - 出典: https://support.microsoft.com/en-us/accessibility/windows/keyboard-shortcuts-in-windows「Desktop and other general Windows keyboard shortcuts」（2026-12-06 取得）
- U2-4 [確定] 入力の切り替え: Ctrl+Shift はキーボードの配列が複数あるときの切り替え、Ctrl+Spacebar は中国語の IME のオンとオフ、Windows キー+Spacebar と Windows キー+Shift+Spacebar は入力の言語と配列を前と後ろへ、Windows キー+Ctrl+Spacebar は前に選んだ入力へ、Windows キー+/ は IME の再変換、Windows キー+. か Windows キー+; は絵文字のパネル。
  - 出典: https://support.microsoft.com/en-us/accessibility/windows/keyboard-shortcuts-in-windows「Desktop and other general Windows keyboard shortcuts」「Windows key keyboard shortcuts」（2026-12-06 取得）
- U2-5 [確定] Windows キーの組み合わせ（抜粋）: Windows キーだけでスタートメニュー、+D でデスクトップ、+I で設定、+L でロック、+M で全部の窓を最小化、+Up arrow で最大化、+Down arrow で最小化、+Left arrow と +Right arrow で左右へスナップ、+Tab でタスクビュー、+V でクリップボードの履歴、+Z でスナップレイアウト、+Shift+S で画面の範囲の取り込み、+H で音声入力、+comma でデスクトップをのぞく。+Shift+Enter は、作業中の窓が UWP のアプリなら全画面にする。
  - 出典: https://support.microsoft.com/en-us/accessibility/windows/keyboard-shortcuts-in-windows「Windows key keyboard shortcuts」（2026-12-06 取得）
- U2-6 [確定] 仮想デスクトップは、Windows キー+Ctrl+D で作り、Windows キー+Ctrl+Right arrow と Windows キー+Ctrl+Left arrow で切り替え、Windows キー+Ctrl+F4 で閉じる。
  - 出典: https://support.microsoft.com/en-us/accessibility/windows/keyboard-shortcuts-in-windows「Multiple desktops keyboard shortcuts」（2026-12-06 取得）
- U2-7 [確定] ダイアログでは Ctrl+Tab と Ctrl+Shift+Tab でタブを進む・戻る、Tab と Shift+Tab で項目を進む・戻る。エクスプローラーでは F2 で名前の変更、F11 は "Maximize or minimize the active window"、Shift+F10 は選んだ項目のコンテキストメニュー、Ctrl+N は新しい窓、Ctrl+W は作業中のタブを閉じる（タブが1つなら窓）、Ctrl+T は新しいタブ。
  - 出典: https://support.microsoft.com/en-us/accessibility/windows/keyboard-shortcuts-in-windows「Dialog box keyboard shortcuts」「File Explorer keyboard shortcuts」（2026-12-06 取得）
- U2-8 [確定] Windows 10 のタブでは、Alt+F4 は "Close the active item, or exit the active app"、F10 は "Activate the Menu bar in the active app"、Shift+F10 は "Display the shortcut menu for the selected item"、Alt+Spacebar は作業中の窓のショートカットメニュー。
  - 出典: https://support.microsoft.com/en-us/accessibility/windows/keyboard-shortcuts-in-windows の Windows 10 のタブ「Copy, paste, and other general keyboard shortcuts」（2026-12-06 取得）
- U2-9 [確定] この頁（2つのタブ）に、F1、F12、Ctrl+O、Ctrl+,、メニューのキー（Application キー）の項目は無い。Ctrl+Q は Windows キー+Ctrl+Q（Quick Assist）の中にだけ出る。
  - 出典: https://support.microsoft.com/en-us/accessibility/windows/keyboard-shortcuts-in-windows の本文全体（2026-12-06 取得）。検索語は "F1"（F10〜F19 を除く）、"F12"、"Ctrl+O"、"Ctrl+,"、"Ctrl+comma"、"Menu key"、"Application key"、"context menu key" でどれも0件、"Ctrl+Q" は2件（2つのタブの Windows キー+Ctrl+Q）
- U2-10 [確定] Microsoft IME の日本語のキーボード（106/109 キー）の Microsoft IME のキーの設定では、半角/全角 のキーで日本語の入力のオンとオフ、英数（Caps lock）でひらがなと英数の切り替え、ひらがな のキーでひらがな、変換 で再変換、無変換 でひらがな・全角カタカナ・半角カタカナの切り替え。特定のキーボードにある ImeOn（あ）のキーはひらがな、ImeOff（A）のキーは半角英数にする。ATOK のキーの設定では、変換 のキーも日本語の入力のオンとオフになる。
  - 出典: https://support.microsoft.com/en-us/windows/microsoft-japanese-ime-da40471d-6b91-4042-ae8b-713a96476916「Keyboard shortcuts」の「Key template: Microsoft IME」「Key template: ATOK」（2026-12-06 取得）
- U2-11 [確定] 同じ頁のほかのキー: 入力中の文字を F6 でひらがな、F7 で全角カタカナ、F8 で半角カタカナ、F9 で全角英数、F10 で半角英数に変え、Ctrl+Shift+F10 で IME のプライベートモードを切り替える。英語のキーボード（101/102 キー）では、Alt+Backquote（`）で日本語の入力のオンとオフ、Ctrl+Caps lock が日本語のキーボードの ひらがな のキーに当たる。
  - 出典: https://support.microsoft.com/en-us/windows/microsoft-japanese-ime-da40471d-6b91-4042-ae8b-713a96476916「Other keyboard shortcuts」「General keyboard shortcuts」（2026-12-06 取得）
- U2-12 [確定] Microsoft Learn の「Keyboard accelerators」は、アクセラレーター（アプリのコマンドを呼ぶキー）を Windows のアプリの間でそろえるよう勧め、共通のアクセラレーターの表を置く（抜粋）。編集は Ctrl+E（編集の開始）、Ctrl+A、Ctrl+H（検索と置換）、Ctrl+Z、Ctrl+Y（やり直し）、Ctrl+X、Ctrl+C か Ctrl+Insert、Ctrl+V か Shift+Insert、F2（名前の変更）、Ctrl+N（新しい項目）、Del か Ctrl+D（削除）。移動は Ctrl+F（検索）、F3（次の結果）、F6 と Shift+F6（次と前のペイン）。そのほかは F5 か Ctrl+R（更新）、Ctrl++（拡大）、Ctrl+-（縮小）、Ctrl+0（既定の大きさ）、Ctrl+S、Ctrl+W（閉じる）、Ctrl+P、Ctrl+D（お気に入り）。
  - 出典: https://learn.microsoft.com/en-us/windows/apps/develop/input/keyboard-accelerators「Common Keyboard Accelerators」（2026-12-06 取得）
- U2-13 [確定] この表に、Ctrl+O（開く）、Ctrl+Q（終了）、F1（ヘルプ）、F11 と全画面、Ctrl+,（設定）は無い。表の後の段落は、組み合わせの一部はローカライズした Windows で使えない（スペイン語版では太字に Ctrl+B でなく Ctrl+N を使う）と書き、Overview は、アクセラレーターはキーを押し続けると繰り返し、この動きは変えられないと書く。
  - 出典: https://learn.microsoft.com/en-us/windows/apps/develop/input/keyboard-accelerators「Common Keyboard Accelerators」の表と表の後の段落、「Overview」（2026-12-06 取得）
- U2-14 [確定] 「Keyboard interactions」: Esc は一時的な UI（とその中の操作）を取り消し、アプリの UI を閉じたり戻ったりはしない。Home と End は一覧の最初と最後の要素へフォーカスを移し、Page up と Page down は1頁（ふつうは見えている高さ）送ってフォーカスを上端か下端へ移す。F6 はペインや主な区画を巡り、Shift-F6 は逆に巡る。
  - 出典: https://learn.microsoft.com/en-us/windows/apps/develop/input/keyboard-interactions「Esc key」「Home and End keys」「Page up and Page down keys」「F6 key」（2026-12-06 取得）
- U2-15 [確定] 同じ頁は、アクセラレーターはふつう Ctrl と英字のキー、アクセスキー（UI の要素へ移るキー）は Alt と英数字と書き、Windows のシステムのキーは Alt と英数字でないキー、および Windows キーも使う、と書く。共通のキーの表（"a small sample"）は Ctrl+A、Shift+矢印、Ctrl+S、Ctrl+F、Ctrl+P、Ctrl+C、Ctrl+X、Ctrl+V、Ctrl+Z、次のタブ Ctrl+Tab、タブを閉じる "Ctrl+F4 or Ctrl+W"、Semantic zoom "Ctrl++ or Ctrl+-"。
  - 出典: https://learn.microsoft.com/en-us/windows/apps/develop/input/keyboard-interactions「Keyboard shortcuts」「Accelerators」「Common keyboard shortcuts」（2026-12-06 取得）
- U2-16 [確定] UX ガイドの「Keyboard」は、システム全体で効くキーをプログラムに割り当てようとしない（"Don't try to assign system-wide program shortcut keys"）と書き、理由にプログラムのキーは入力のフォーカスがあるときだけ効くことを挙げる。標準でない割り当てには Ctrl+G、J、K、L、M、Q、R、T、Ctrl+数字、F7、F8、F9、F12、Shift+F2〜F5・F7〜F9・F11・F12、Alt+F4 以外の Alt+F キーを勧め、例として F1 はヘルプ、Shift+F1 は文脈のヘルプと書く。
  - 出典: https://learn.microsoft.com/en-us/windows/win32/uxguide/inter-keyboard「Shortcut keys」「Choosing shortcut keys」（2026-12-06 取得）
- U2-17 [確定] 同じ頁の「しないこと」: Windows キーをプログラムのキーに使わない（"reserved for Windows use"。今は使っていない組み合わせも）、Application キーを修飾キーに使わない、Windows が使うキーを使わない（入力のフォーカスがあるときに Windows のキーとぶつかる）、Alt+英数字を使わない（アクセスキーとぶつかる）、Ctrl+Alt を使わない（言語によっては AltGr として文字を打つ）、記号 @ $ {} [] \ ~ | ^ ' < > を使わない。
  - 出典: https://learn.microsoft.com/en-us/windows/win32/uxguide/inter-keyboard「Choosing shortcut keys (what not to do)」（2026-12-06 取得）
- U2-18 [確定] 同じ頁の書き方の決まり: 修飾キーは "Windows logo, Application, Ctrl, Alt, Shift" の順に書き、プラス記号で空白なしにつなぐ（Ctrl+A、Shift+F5）。Shift が要る記号は Shift を足して書く（Ctrl+Shift+?、Ctrl+Shift+comma）。
  - 出典: https://learn.microsoft.com/en-us/windows/win32/uxguide/inter-keyboard「Documentation」（2026-12-06 取得）
- U2-19 [確定] 今の Microsoft Writing Style Guide の「Keys and keyboard shortcuts」は修飾キーの順を決める文を持たず、キーの組み合わせの例に "Alt+Ctrl+S" を挙げる。Shift が要る記号は Shift と記号の名前で書く（Ctrl+Shift+?、Ctrl+Shift+Comma）。「Formatting text in instructions」は、プラス記号の前後に空白を入れないと書く（例 Ctrl+Alt+Del）。
  - 出典: https://learn.microsoft.com/en-us/style-guide/a-z-word-list-term-collections/term-collections/keys-keyboard-shortcuts「Keyboard actions and access」「Special character names」、https://learn.microsoft.com/en-us/style-guide/procedures-instructions/formatting-text-in-instructions「In documentation and technical content」の表の "Key names, combinations, and sequences" の行（2026-12-06 取得）
- U2-20 [確定] 旧版の「Keyboard Interface Summary」の共通のキーの表は、表に挙げた以外の機能にこれらのキーを割り当てない、として、Ctrl+A、C、F、N、O、P、S、V、X、Z、F1（文脈のヘルプの窓）、Shift+F1、Shift+F10（ショートカットメニュー）、Alt（メニューバーのモード）、Alt+Tab、Alt+Spacebar、Alt+Enter、Alt+F4、Ctrl+Esc、Ctrl+Tab などを並べ、Ctrl+Alt+Del を "Reserved for system use" とする。Windows キーの表は、Application キーで選んだ物のショートカットメニューを出すと書き、Windows キーの組み合わせは今使っていないものも含めてシステムが決めるために取ってある（"reserved for definition by the system only"）と書く。
  - 出典: https://learn.microsoft.com/en-us/previous-versions/ms997427(v=msdn.10)「Common Shortcut Keys」「Windows Keys」の表とその前の段落（2026-12-06 取得）
- U2-21 [確定] 旧版の「Guidelines for Keyboard User Interface Design」（2002年4月）の付録の表は、F1 を "Display Application Help"、Application キーと Shift+F10 をショートカットメニュー、Alt と F10 をメニューバーのモード、Ctrl+Tab と F6 を次のペイン、Alt+F4 を閉じるか終了とする。本文は Alt+英字を避ける理由の1つに、Alt+~ が日本語の入力の編集器を呼び出すことを挙げる。
  - 出典: https://learn.microsoft.com/en-us/previous-versions/windows/desktop/dnacc/guidelines-for-keyboard-user-interface-design「Assigning Shortcut Keys」、付録「Windows Shortcut Keys」の「General Shortcut Keys for Applications」「Navigation and Window Controls Shortcut Keys」「Menu Controls Shortcut Keys」（2026-12-06 取得）
- U2-22 [確定] 読んだ Microsoft の10頁のどれにも Ctrl+, は無い。全画面に当たる割り当ては Windows キー+Shift+Enter（UWP のアプリ）だけで、F11 はエクスプローラーの "Maximize or minimize the active window" と、UX ガイドが標準でない割り当てに勧める Shift+F11 にだけ出る。Windows の設定を開くのは Windows キー+I（U2-5）。
  - 出典: 検索した頁と検索語は「見つからなかったもの」。Windows キー+I は https://support.microsoft.com/en-us/accessibility/windows/keyboard-shortcuts-in-windows「Windows key keyboard shortcuts」（2026-12-06 取得）
- U2-23 [判定不能] Windows キーの組み合わせ、Alt+Tab、Ctrl+Alt+Del、Alt+Spacebar、Ctrl+Shift+Esc、入力の切り替えのキーが、アプリの窓へ届くか（OS が先に取るか）。文書は Windows キーの組み合わせを Windows のために取ってあると書き（U2-17、U2-20）、Ctrl+Alt+Del を "Reserved for system use" と書くが、キーのイベントがアプリへ届くかは書いていない。
  - 出典: 探した場所は https://support.microsoft.com/en-us/accessibility/windows/keyboard-shortcuts-in-windows 、https://learn.microsoft.com/en-us/windows/apps/develop/input/ の下の keyboard-accelerators と keyboard-interactions、https://learn.microsoft.com/en-us/windows/win32/uxguide/inter-keyboard 、旧版の https://learn.microsoft.com/en-us/previous-versions/ms997427(v=msdn.10) と https://learn.microsoft.com/en-us/previous-versions/windows/desktop/dnacc/guidelines-for-keyboard-user-interface-design （2026-12-06 取得）。検索語は "reserved"、"conflict"、"intercept"、"precedence"、"takes priority"、"never receive"、"not receive"、"before the app"、"priority"。当たったのは、U2-17 と U2-20 の文、2002年の指針の、システムが取っている組み合わせと、全体のキーを持つアプリや支援技術とのぶつかりを避けるよう書く文、アクセスキーどうしの衝突、割り当てを変えられるようにする文、アプリの中の入力イベントの順（XAML）と、文字の欄では文字の入力がほかのキーの命令より優先するという説明だけ

### U3 GNOME

- U3-1 [確定] GNOME の HIG の標準のキーの頁は、アプリの間でそろうようにこの決まりに従う（"should be adhered to"）と書く。基本のキーは Close Ctrl+W（今のタブか窓を閉じる）、Quit Ctrl+Q（全部の窓を含めてアプリを閉じる）、Help F1（ヘルプのアプリでそのアプリの頁を開く）、Side Pane F9（補助の枠の表示を切り替える）、Menu F10（主メニューか副メニューを開く）、Keyboard Shortcuts Ctrl+?（キーの一覧のダイアログを開く）、Preferences Ctrl+,（設定の窓を開く）。
  - 出典: Teams/Websites/developer.gnome.org-hig@97028eac source/reference/keyboard.rst L4, L16-36。公開頁 https://developer.gnome.org/hig/reference/keyboard.html「Basic Shortcuts」（2026-12-06 取得）
- U3-2 [確定] 内容とファイルは New Ctrl+N、Open Ctrl+O、Save Ctrl+S、Save As Shift+Ctrl+S、Print Ctrl+P、Print Preview Shift+Ctrl+P、Send Ctrl+M（送るか共有する）、Properties Alt+Return。編集は Undo Ctrl+Z、Redo Shift+Ctrl+Z、Cut Ctrl+X、Copy Ctrl+C、Paste Ctrl+V、Paste Special Shift+Ctrl+V、Duplicate Ctrl+U、Select All Ctrl+A、Deselect All Shift+Ctrl+A、Find Ctrl+F、Find Next Ctrl+G、Find Previous Shift+Ctrl+G、Replace Ctrl+H。
  - 出典: Teams/Websites/developer.gnome.org-hig@97028eac source/reference/keyboard.rst L48-71, L83-121。公開頁 https://developer.gnome.org/hig/reference/keyboard.html「Content & Files」「Editing」（2026-12-06 取得）
- U3-3 [確定] 表示は Zoom In Ctrl++、Zoom Out Ctrl+-、Normal Size Ctrl+0、Reload Ctrl+R。移動は Back Alt+←、Forward Alt+→、Up Alt+↑、Home Alt+Home、Enter Location Ctrl+L、前と次の頁 PageUp と PageDown、最初と最後の頁 Ctrl+Home と Ctrl+End。
  - 出典: Teams/Websites/developer.gnome.org-hig@97028eac source/reference/keyboard.rst L133-144, L195-221。公開頁 https://developer.gnome.org/hig/reference/keyboard.html「View Options」「Navigation」（2026-12-06 取得）
- U3-4 [確定] 「Legacy System Reserved Shortcuts」は、システムが使うのでアプリは避ける、として、Alt+Tab と Shift+Alt+Tab、Alt+Tab+`、Alt+F4、Alt+F6、Alt+F7（窓の移動）、Alt+F8（大きさの変更）、Alt+F5（最大化の解除）、Ctrl+Alt+Tab、Alt+Space（窓のメニュー）、Ctrl+Alt+Delete（電源を切る）を並べる。
  - 出典: Teams/Websites/developer.gnome.org-hig@97028eac source/reference/keyboard.rst L224-256。公開頁 https://developer.gnome.org/hig/reference/keyboard.html「Legacy System Reserved Shortcuts」（2026-12-06 取得）
- U3-5 [確定] 同じ頁は、キーの一覧のダイアログではキーを節に分け、節の名前と分け方はメニューバーの慣習に従い、全般のキーは "File" でなく "General" に置く、と書く。
  - 出典: Teams/Websites/developer.gnome.org-hig@97028eac source/reference/keyboard.rst L258-261。公開頁 https://developer.gnome.org/hig/reference/keyboard.html「Sections」（2026-12-06 取得）
- U3-6 [確定] HIG のキーボードの指針: 対応する機能には GNOME の標準のキーを使い、標準でないキーには Ctrl と英字を、逆の操作や広げる操作には Shift+Ctrl と英字を使う。Alt はアクセスキーとぶつかるのでキーに使わず、GNOME は Super をシステムのキーのために取っている（"reserves the use of the Super key"）ので、アプリは Super を使わない、と書く。
  - 出典: Teams/Websites/developer.gnome.org-hig@97028eac source/guidelines/keyboard.rst L17, L21-27。公開頁 https://developer.gnome.org/hig/guidelines/keyboard.html「Shortcut Keys」（2026-12-06 取得）
- U3-7 [確定] 同じ頁の「Standard Navigation Keys」（GNOME の UI の要素の大半で自動で働く、と書く）: Tab と Shift+Tab で次と前のコントロール、Tab に別の役目があるときは Ctrl+Tab と Shift+Ctrl+Tab、Return で作動、Space で切り替え、F10 で主メニューか副メニュー、Menu か Shift+F10 でフォーカスのある所のコンテキストメニュー、Esc で一時的な入れ物（メニュー、ポップオーバー、ダイアログ）を閉じる。
  - 出典: Teams/Websites/developer.gnome.org-hig@97028eac source/guidelines/keyboard.rst L63-91。公開頁 https://developer.gnome.org/hig/guidelines/keyboard.html「Standard Navigation Keys」（2026-12-06 取得）
- U3-8 [確定] 主メニュー（ヘッダーバーのメニューのボタン）の標準の項目は Preferences、Keyboard Shortcuts、Help、About App で、メニューの末尾にまとめ、Close と Quit は入れない、と書く。窓は Ctrl+W で閉じ、モーダルの窓は Esc でも閉じる。検索は、欄にフォーカスが無くても打てば始まる（type to search）、Ctrl+F、ヘッダーバーの検索のボタンの3つで開く。
  - 出典: Teams/Websites/developer.gnome.org-hig@97028eac source/patterns/controls/menus.rst L49-67、source/patterns/containers/windows.rst L35、source/patterns/nav/search.rst L25-29
- U3-9 [確定] HIG の .rst 55 ファイルでは、Shift と Ctrl の組み合わせを Shift+Ctrl の順で書いた所が10か所、Ctrl+Shift の順は0か所。修飾キーの順を決める文は無い（"modifier" で0件）。
  - 出典: Teams/Websites/developer.gnome.org-hig@97028eac source/ の下の .rst 55 ファイルを文字列で数えた
- U3-10 [確定] 標準のキーの表に全画面（F11 など）の行は無い。55 ファイルで "fullscreen" などに当たるのは、ツールチップの文の例（"Show the current image in fullscreen mode"）の1ファイルだけ。
  - 出典: Teams/Websites/developer.gnome.org-hig@97028eac source/reference/keyboard.rst 全体、source/patterns/feedback/tooltips.rst L30-31。検索語は「見つからなかったもの」
- U3-11 [確定] GNOME Help の「Useful keyboard shortcuts」: Super で Activities overview（アクティビティ画面）とデスクトップを切り替え、Alt+F2 でコマンドの窓、Super+Tab で窓の切り替え、Super+` で同じアプリの窓の切り替え（キーは Tab の上）、Alt+Esc で今のワークスペースの窓の切り替え、Ctrl+Alt+Tab でトップバーへフォーカス、Super+A でアプリの一覧、Super+Page Up と Super+Page Down でワークスペースの切り替え、Ctrl+Alt+Delete で電源を切るダイアログ、Super+L で画面のロック、Super+V で通知の一覧。画面の取り込みは Print、Alt+Print、Shift+Print、録画は Shift+Ctrl+Alt+R。
  - 出典: https://help.gnome.org/gnome-help/shell-keyboard-shortcuts.html「Getting around the desktop」「Capturing from the screen」（2026-12-06 取得）
- U3-12 [確定] GNOME Help の「Set keyboard shortcuts」の既定の一覧: 入力ソースは Super+Space で次、Shift+Super+Space で前。窓は Alt+Space で窓のメニュー、Alt+F4 で閉じる、Super+H で隠す、Super+↑ で最大化、Super+↓ で元へ、Alt+F7 で移動、Alt+F8 で大きさの変更、Alt+F10 で最大化の切り替え、Super+← と Super+→ で左右の分割で、"Toggle fullscreen mode" は Disabled。システムは Super+S でシステムのメニュー、Super+N で通知へフォーカス、Super+Esc で "Restore the keyboard shortcuts"、Alt+F2 で実行の窓。
  - 出典: https://help.gnome.org/gnome-help/keyboard-shortcuts-set.html「Pre-defined shortcuts」の Typing、Windows、System（2026-12-06 取得）
- U3-13 [確定] 同じ一覧の Navigation は、"Switch applications" が Super+Tab、"Switch windows" が Disabled、"Switch windows directly" が Alt+Esc、"Switch windows of an app directly" が Alt+F6、"Switch system controls" が Ctrl+Alt+Tab、ワークスペースの左右が Super+Page Up と Super+Page Down。ワークスペースの頁は、Ctrl+Alt+← と Ctrl+Alt+→ でも移れると書く。
  - 出典: https://help.gnome.org/gnome-help/keyboard-shortcuts-set.html「Pre-defined shortcuts」の Navigation、https://help.gnome.org/gnome-help/shell-workspaces-switch.html「Using the keyboard」（2026-12-06 取得）
- U3-14 [確定] 窓の管理のキーの既定値（GSettings の schema）: switch-applications は Super+Tab と Alt+Tab、switch-windows は空、switch-group は Super と Alt の Above_Tab（Tab の上のキー）、cycle-windows は Alt+Escape、close は Alt+F4、activate-window-menu は Alt+space、toggle-fullscreen は空、toggle-maximized は Alt+F10、maximize は Super+Up、unmaximize は Super+Down と Alt+F5、minimize は Super+h、begin-move は Alt+F7、begin-resize は Alt+F8、panel-run-dialog は Alt+F2、switch-panels は Ctrl+Alt+Tab。ワークスペースの左右は Super+Page_Up と Super+Page_Down、Super+Alt+Left と Super+Alt+Right、Ctrl+Alt+Left と Ctrl+Alt+Right ほか、入力ソースの切り替えは Super+space（逆は Shift+Super+space）と XF86Keyboard。
  - 出典: GNOME/gsettings-desktop-schemas@1db238b6 schemas/org.gnome.desktop.wm.keybindings.gschema.xml.in L54-59, L74-75, L82-83, L90-91, L98-99, L114-115, L138-139, L146-147, L150-151, L154-155, L162-183, L330-336
- U3-15 [確定] 単独の Alt+Tab は、読んだ GNOME Help の5頁に出ない（"Alt+Tab" で当たるのは Ctrl+Alt+Tab の2件だけ）。schema では switch-applications の既定に入っている（U3-14）。
  - 出典: GNOME Help の5頁（版の節の URL、2026-12-06 取得）の本文を検索、GNOME/gsettings-desktop-schemas@1db238b6 schemas/org.gnome.desktop.wm.keybindings.gschema.xml.in L82-83

### U4 KDE

- U4-1 [確定] KDE の HIG は、すべての操作にキーを割り当てるか、少なくとも利用者が割り当てられるようにし、標準の操作には KStandardShortcut のキーを使う、と書く。アプリに固有のキーに Meta を使わず、Meta はシステム全体のキーのために取ってある（"reserved for global shortcuts"）と書く。
  - 出典: documentation/develop-kde-org@d211c6bb content/hig/powerful_when_needed.md L29-36。公開頁 https://develop.kde.org/hig/powerful_when_needed/「Accelerators for experts」（2026-12-06 取得）
- U4-2 [確定] 同じ HIG は、ノートパソコンの利用者のために、キーは修飾キーと英数字で決め、F キーだけにしない（"never just a function key"）と書く。
  - 出典: documentation/develop-kde-org@d211c6bb content/hig/layout_and_nav.md L98-101。公開頁 https://develop.kde.org/hig/layout_and_nav/（2026-12-06 取得）
- U4-3 [確定] KStandardShortcut の API の文書は、これを全部の KDE のアプリで使う標準のキーとし、利用者が変えられるので既定の動きを決め打ちしない（"do not hardcode the default behavior"）と書く。
  - 出典: https://api.kde.org/kstandardshortcut.html「Detailed Description」（2026-12-06 取得）
- U4-4 [確定] ソースの既定（macOS 以外）: Open Ctrl+O、New Ctrl+N、Close Ctrl+W と Ctrl+Escape（API の文書の close() は Ctrl-w だけを書く）、Save Ctrl+S、Print Ctrl+P、Quit Ctrl+Q、Undo Ctrl+Z、Redo Ctrl+Shift+Z、Cut Ctrl+X と Shift+Delete、Copy Ctrl+C と Ctrl+Insert、Paste Ctrl+V と Shift+Insert、SelectAll Ctrl+A、Find Ctrl+F、FindNext F3、Replace Ctrl+R、Reload F5 と Refresh のキー、GotoLine Ctrl+G、ZoomIn Ctrl+Plus と Ctrl+Equal、ZoomOut Ctrl+Minus、ActualSize Ctrl+0、Help F1、WhatsThis Shift+F1。FindNext と GotoLine は macOS で別の値になる。
  - 出典: frameworks/kconfig@c6cda9a6 src/gui/kstandardshortcut.cpp L72-100, L103-123, L132-138, L171-197, L269-275, L301-311, L344-357, L394-401, L480-486
- U4-5 [確定] 設定、全画面、メニューまわり: Preferences（表示名 "Configure Application"）は Ctrl+Shift+Comma、KeyBindings（表示名 "Key Bindings"。API の文書は "Display the configure key bindings dialog"）は Ctrl+Alt+Comma、FullScreen（"Full Screen Mode"）は Ctrl+Shift+F（macOS では別の値）、ShowMenubar は Ctrl+M、OpenMainMenu（メニューバーかハンバーガーメニューを開く。6.0 から）は F10、OpenContextMenu（6.0 から）は Menu のキーと Shift+F10。ShowToolbar と ShowStatusbar に既定のキーは無い。
  - 出典: frameworks/kconfig@c6cda9a6 src/gui/kstandardshortcut.cpp L358-377, L539-566, L647-660。https://api.kde.org/kstandardshortcut.html の StandardShortcut の表と関数の説明（2026-12-06 取得）
- U4-6 [確定] GNOME（U3-1〜U3-3）と KDE（U4-4、U4-5）で違うキー: 設定は GNOME が Ctrl+,、KDE が Ctrl+Shift+,。キーの一覧は GNOME が Ctrl+?（一覧のダイアログ）、KDE が Ctrl+Alt+,（キー割り当ての設定のダイアログ）。全画面は GNOME の表に無く、KDE は Ctrl+Shift+F。Ctrl+M は GNOME が Send、KDE がメニューバーの表示。再読み込みは GNOME が Ctrl+R、KDE が F5。置換は GNOME が Ctrl+H、KDE が Ctrl+R。次を探すは GNOME が Ctrl+G、KDE が F3（KDE の Ctrl+G は行へ移動）。
  - 出典: Teams/Websites/developer.gnome.org-hig@97028eac source/reference/keyboard.rst L31-36, L66-68, L113-115, L119-121, L142-144（全画面の行が無いことは U3-10）。frameworks/kconfig@c6cda9a6 src/gui/kstandardshortcut.cpp L172-183, L191-197, L269-275, L301-311, L358-377, L553-566
- U4-7 [確定] GNOME と KDE で同じキー: Ctrl+W（閉じる）、Ctrl+Q（終了）、F1（ヘルプ）、F10（メニュー）、Menu と Shift+F10（コンテキストメニュー）、Ctrl+N、Ctrl+O、Ctrl+S、Ctrl+P、Ctrl+Z、Shift+Ctrl+Z（KDE の表記は Ctrl+Shift+Z）、Ctrl+X、Ctrl+C、Ctrl+V、Ctrl+A、Ctrl+F、Ctrl++、Ctrl+-、Ctrl+0。
  - 出典: Teams/Websites/developer.gnome.org-hig@97028eac source/reference/keyboard.rst L16-24, L28-30, L48-56, L60-62, L83-97, L104-112, L133-141、source/guidelines/keyboard.rst L63-91。frameworks/kconfig@c6cda9a6 src/gui/kstandardshortcut.cpp L72-100, L103-123, L132-138, L171, L344-357, L394, L480-486, L647-660

### U5 WebView2（Windows）

- U5-1 [確定] AreBrowserAcceleratorKeysEnabled を FALSE にすると、ブラウザーに固有の機能を呼ぶアクセラレーターが止まる。挙げてあるのは "including but not limited to" として、Ctrl-F と F3（頁の中の検索）、Ctrl-P（印刷）、Ctrl-R と F5（再読み込み）、Ctrl-Plus と Ctrl-Minus（ズーム）、Ctrl-Shift-C と F12（DevTools）、戻る・進む・検索の専用のキー。既定は TRUE で、WebView2 Win32 の 1.0.864.35 で入った。
  - 出典: https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2settings3?view=webview2-1.0.4314.35「put_AreBrowserAcceleratorKeysEnabled」「Applies to」（2026-12-06 取得）
- U5-2 [確定] FALSE でも、移動と文字の編集のアクセラレーター（Home、End、Page Up、Page Down、Ctrl-X、Ctrl-C、Ctrl-V、Ctrl-A、Ctrl-Z）は止まらず、AcceleratorKeyPressed のイベントで処理済みにしない限り常に効く、と書く。この設定は AcceleratorKeyPressed に影響せず、イベントは有効かどうかにかかわらず全部のアクセラレーターで起きる。
  - 出典: https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2settings3?view=webview2-1.0.4314.35「put_AreBrowserAcceleratorKeysEnabled」（2026-12-06 取得）
- U5-3 [確定] 同じ頁のサンプルのコードは、設定を変えた後に、ブラウザーに固有のアクセラレーターは次の移動の後に止まる（"after the next navigation"）という文を出す。
  - 出典: https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2settings3?view=webview2-1.0.4314.35 のサンプルのコード（2026-12-06 取得）
- U5-4 [確定] AcceleratorKeyPressed は、WebView にフォーカスがあるときにアクセラレーターを押すか離すと起きる。アクセラレーターとみなすのは Ctrl か Alt を押しているときと、文字にならないキーで、Shift などは決してみなさず、Escape は常にみなす。押し続けの繰り返しでも起き、窓のある形（windowed）ではハンドラーを同期で呼び、終わるまでブラウザーのプロセスは止まる。
  - 出典: https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2controller?view=webview2-1.0.4314.35「add_AcceleratorKeyPressed」（2026-12-06 取得）
- U5-5 [確定] イベントの引数の Handled を TRUE にすると、WebView はそのアクセラレーターの既定の動きをしない（"prevents the WebView from performing the default action"）。
  - 出典: https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2acceleratorkeypressedeventargs?view=webview2-1.0.4314.35「get_Handled」（2026-12-06 取得）
- U5-6 [確定] ブラウザーのアクセラレーターを押したときの伝わる順は、(1) AcceleratorKeyPressed が起きる、(2) WebView2 のブラウザーの機能のアクセラレーターの処理、(3) ウェブの内容の処理。(3) は、キーの組み合わせがブラウザーの操作に取ってあるもの（"reserved for browser actions"）でなければ、キーのイベントがウェブの内容へ伝わり、JavaScript のイベントリスナーが受けて応じられる、と書く。途中のどこかで Handled にすると伝わるのが止まり、ウェブの内容はキーを受けない。
  - 出典: https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2acceleratorkeypressedeventargs2?view=webview2-1.0.4314.35「put_IsBrowserAcceleratorKeyEnabled」（2026-12-06 取得）
- U5-7 [確定] IsBrowserAcceleratorKeyEnabled（キーごと。1.0.2210.55 で入った）を FALSE にすると、ブラウザーは (2) の処理を飛ばし、伝わるのは続いて、ウェブの内容がキーの組み合わせを受ける。AreBrowserAcceleratorKeysEnabled はこのプロパティの既定値を決め、それを FALSE にした後で特定のキーだけブラウザーに処理させるには、そのキーで TRUE にする。.NET の参照も同じことを書くが、(1)〜(3) の順の箇条は無い。
  - 出典: https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2acceleratorkeypressedeventargs2?view=webview2-1.0.4314.35「put_IsBrowserAcceleratorKeyEnabled」「Applies to」、https://learn.microsoft.com/en-us/dotnet/api/microsoft.web.webview2.core.corewebview2acceleratorkeypressedeventargs.isbrowseracceleratorkeyenabled?view=webview2-dotnet-1.0.4314.35「Remarks」（2026-12-06 取得）
- U5-8 [確定] AreDevToolsEnabled は、利用者がコンテキストメニューかキーで DevTools の窓を開けるかを決める（既定 TRUE）。IsZoomControlEnabled を無効にすると、利用者は Ctrl++、Ctrl+-、Ctrl とマウスのホイールでズームできないが、ZoomFactor の API ではズームを変えられる（既定 TRUE）。
  - 出典: https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2settings?view=webview2-1.0.4314.35「get_AreDevToolsEnabled」「get_IsZoomControlEnabled」（2026-12-06 取得）
- U5-9 [確定] WebView2 のアプリで DevTools を開くのは、F12、Ctrl+Shift+I、頁の右クリックの Inspect。キーとメニューの項目を外したときは、OpenDevToolsWindow の API か、ブラウザーの引数 --auto-open-devtools-for-tabs で開ける、と書く。
  - 出典: https://learn.microsoft.com/en-us/microsoft-edge/webview2/how-to/debug-devtools 冒頭の段落（2026-12-06 取得）
- U5-10 [確定] WebView2 の API の概要の頁は、WebView2 にフォーカスがあるとき、利用者の入力は WebView2 が直接受ける（"directly receives input from the user"）と書き、アプリは特定のアクセラレーターを横取りして処理するか、ブラウザーの通常のアクセラレーターの動きを止めたいことがある、と書く。
  - 出典: https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/overview-features-apis「Keyboard accelerators」（2026-12-06 取得）
- U5-11 [判定不能] 有効なままのブラウザーのアクセラレーター（Ctrl+P、Ctrl+F、F5 など）を押したとき、頁の JavaScript が keydown を受けるか、受けて preventDefault() を呼べばブラウザーの動きを止められるか。U5-6 の順は (2) のブラウザーの処理を (3) のウェブの内容より前に置き、(3) は "isn't reserved for browser actions" のときに伝わると書くが、取ってあるキーが頁に届かないとは明記せず、preventDefault にも触れない。
  - 出典: 探した場所は https://learn.microsoft.com/en-us/microsoft-edge/webview2/ の下の Win32 の参照の5頁と解説の2頁、https://learn.microsoft.com/en-us/dotnet/api/ の下の .NET の参照の2頁（URL の全体は「版」の節。2026-12-06 取得）。検索語は "preventDefault"（0件）、"keydown"（Win32 の参照の WM_KEYDOWN とサンプルのコードの WasKeyDown の2件）、"JavaScript" と "web content"（キーに触れるのは U5-6 と U5-7 の文だけ。API の概要の頁の Zooming の段落では、"web content" に当たる文はキーに触れず、次の文が Ctrl とマウスのホイールでの拡大縮小に触れる。ページへ渡る順には触れない）
- U5-12 [判定不能] AreBrowserAcceleratorKeysEnabled を FALSE にしたとき、Ctrl+Shift+I（DevTools）も止まるか。設定の一覧は "including but not limited to" として DevTools には Ctrl-Shift-C と F12 だけを挙げ、AreDevToolsEnabled はキーの名前を挙げない。
  - 出典: 探した場所は U5-11 と同じ9頁（https://learn.microsoft.com/en-us/microsoft-edge/webview2/ と https://learn.microsoft.com/en-us/dotnet/api/ の下。2026-12-06 取得）。検索語は "Ctrl+Shift+I" と "Ctrl-Shift-I"。当たったのは「Debug WebView2 apps with Microsoft Edge DevTools」の1件だけ

### U6 WebKitGTK と GTK 3（Linux）

- U6-1 [確定] WebKitGTK の設定 enable-developer-extras は、Web Inspector などの開発者の道具を有効にするかを決め、既定は FALSE。API 4.1（2.42.5）と 6.0（2.54.4）の文書で同じ。
  - 出典: https://webkitgtk.org/reference/webkit2gtk/stable/property.Settings.enable-developer-extras.html「Description」、https://webkitgtk.org/reference/webkitgtk/webkitgtk-html-2.54.4.tar.gz の中の同じ名前の頁（2026-12-06 取得）
- U6-2 [確定] WebInspector のクラスの説明は、ウェブビューの設定で enable-developer-extras が true のときだけ Inspector を使え、そうでなければ Inspector は無い、と書く。
  - 出典: https://webkitgtk.org/reference/webkit2gtk/stable/class.WebInspector.html「Description」（2026-12-06 取得）
- U6-3 [確定] ContextMenu.get_event（2.40 から）は、キーボードでコンテキストメニューを出したときは GdkEventKey を、GtkWidget::popup-menu のシグナルで出したときは GDK_NOTHING の型のイベントを返す、と書く。
  - 出典: https://webkitgtk.org/reference/webkit2gtk/webkit2gtk-html-2.42.5.tar.gz の中の method.ContextMenu.get_event.html「Description」（2026-12-06 取得）
- U6-4 [確定] GTK 3 の設定 gtk-menu-bar-accel は "Keybinding to activate the menu bar" で、既定は F10。3.10 から非推奨で、アプリの上書きにはまだ使えるが将来は無視する、と書く。
  - 出典: https://docs.gtk.org/gtk3/property.Settings.gtk-menu-bar-accel.html（2026-12-06 取得）
- U6-5 [確定] GTK 3.24.52 のソースでは、押したキーが gtk-menu-bar-accel と合うと、窓の GTK のタイトルバーの部品（gtk_window_set_titlebar で置いたものか、GTK が窓の飾りを自分で描くときに作るもの）があり、フォーカスがその外にあって部品がフォーカスを受けられれば、そこへフォーカスを移す。そうでなければ見えているメニューバー（GtkMenuBar）の最初のメニューを開き、どちらも無ければキーを使わずに返す。
  - 出典: GNOME/gtk@6a0b360d gtk/gtkwindow.c L4228-4262, L6176-6187, L11814-11881
- U6-6 [確定] GtkWindow の enable-debugging はキーで発火するシグナルで、既定の割り当ては Ctrl-Shift-I と Ctrl-Shift-D。GTK のアプリの動かし方の頁は、GTK Inspector を Ctrl+Shift+I か Ctrl+Shift+D、または環境変数 GTK_DEBUG=interactive で開き、GSettings の org.gtk.Settings.Debug の enable-inspector-keybinding でキーを止められる、と書く。
  - 出典: https://docs.gtk.org/gtk3/signal.Window.enable-debugging.html、https://docs.gtk.org/gtk3/running.html「Interactive debugging」（2026-12-06 取得）
- U6-7 [確定] ソースでは、enable-inspector-keybinding の既定は false（inspector-warning は true）。gtk_window_enable_debugging はこの値が true でなければ何もせずに FALSE を返し、schema が入っていないときも false として扱う。窓のキー割り当ての表で、Ctrl+Shift+I は enable-debugging(FALSE)、Ctrl+Shift+D は enable-debugging(TRUE) に結んである。
  - 出典: GNOME/gtk@6a0b360d gtk/org.gtk.Settings.Debug.gschema.xml L5-21、gtk/gtkwindow.c L1258-1263, L12879-12902, L12924-12930
- U6-8 [確定] GtkWindow がキーの押下を受けたときの既定の処理は、(1) gtk_window_activate_key が、窓に登録されたキーから押したキーに合うニーモニック（下線の文字で呼ぶキー）かアクセラレーター（アクセラレーターのグループと GtkApplication のキー）を探して動かし、合うものが無いとき（と、アクセラレーターのグループが処理せず GtkApplication も無いとき）はメニューバーのキー（U6-5）を見る、(2) gtk_window_propagate_key_event でフォーカスのある部品とその親へ順に渡す、(3) 親のクラスへ渡し、窓のキー割り当ての表（binding set）を使う。前の段がキーを使えば後の段は動かない。文書は (1) と (2) を "normally called by the default ::key_press_event handler" と書くが、順は書いていない。
  - 出典: GNOME/gtk@6a0b360d gtk/gtkwindow.c L8285-8304, L12040-12131。https://docs.gtk.org/gtk3/method.Window.activate_key.html、https://docs.gtk.org/gtk3/method.Window.propagate_key_event.html（2026-12-06 取得）
- U6-9 [確定] GtkWindow のキー割り当ての表には、ほかに Space と KP_Space（フォーカスのある部品を作動）、Return、ISO_Enter、KP_Enter（既定の部品を作動）、矢印（Ctrl 付きとテンキーを含む。フォーカスの移動）、Tab、Ctrl+Tab、Shift+Tab、Ctrl+Shift+Tab（テンキーの Tab を含む。フォーカスの移動）がある。
  - 出典: GNOME/gtk@6a0b360d gtk/gtkwindow.c L622-653, L1244-1273
- U6-10 [確定] GtkWidget のキー割り当ての表では、Shift+F10 と Menu のキーが popup-menu（コンテキストメニュー）、Ctrl+F1 がツールチップのヘルプ、Shift+F1 が What's This のヘルプ（show-help）に結んである。popup-menu の文書は、このシグナルはふつう標準のキー割り当ての仕組みで起きる、と書く。
  - 出典: GNOME/gtk@6a0b360d gtk/gtkwidget.c L3475-3496、https://docs.gtk.org/gtk3/signal.Widget.popup-menu.html（2026-12-06 取得）
- U6-11 [判定不能] WebKitGTK のウェブビュー自身が、Web Inspector を開くキー（F12、Ctrl+Shift+I など）を持つか。文書は enable-developer-extras と WebInspector の API を書くが、開くキーは書いていない。
  - 出典: 探した場所は API 4.1 の一式 https://webkitgtk.org/reference/webkit2gtk/webkit2gtk-html-2.42.5.tar.gz （HTML 1195 ファイル）と API 6.0 の一式 https://webkitgtk.org/reference/webkitgtk/webkitgtk-html-2.54.4.tar.gz （HTML 1191 ファイル）（2026-12-06 取得）。検索語と当たった数は「見つからなかったもの」
- U6-12 [判定不能] WebKitGTK のウェブビューに、キーでのズーム（Ctrl++、Ctrl+-、Ctrl+0 など）があるか。zoom-level の頁と set_zoom_level の頁は拡大率の値（既定 1.0）を説明し、キーに触れない。
  - 出典: https://webkitgtk.org/reference/webkit2gtk/webkit2gtk-html-2.42.5.tar.gz と https://webkitgtk.org/reference/webkitgtk/webkitgtk-html-2.54.4.tar.gz の中の property.WebView.zoom-level.html、method.WebView.set_zoom_level.html、property.Settings.zoom-text-only.html（2026-12-06 取得）。検索語は「見つからなかったもの」
- U6-13 [判定不能] WebKitGTK のウェブビューにフォーカスがあるとき、頁の JavaScript と GTK の窓のアクセラレーターのどちらが先にキーを受けるか。GTK の側は、窓の既定の処理がアクセラレーターとニーモニックを先に、フォーカスのある部品を後に回す（U6-8）。WebKitGTK の文書は、ウェブビューが受けたキーを頁へ渡す順と、頁が使わなかったキーを GTK へ戻すかを書いていない。Tauri の窓の層（tao）がこの既定の処理を使うかは調べていない。
  - 出典: 探した場所は U6-11 と同じ2つの一式（https://webkitgtk.org/reference/webkit2gtk/webkit2gtk-html-2.42.5.tar.gz 、https://webkitgtk.org/reference/webkitgtk/webkitgtk-html-2.54.4.tar.gz 。2026-12-06 取得）。検索語は「見つからなかったもの」

## 見つからなかったもの

- Apple の HIG の標準のキーの表に、内容の拡大・縮小（Command-Plus、Command-Minus、Command-0）と再読み込み（Command-R）が無い。探した場所は HIG の Keyboards の2つの表と Apple サポートの 102650。検索語は "zoom"、"Command-0"、"zero"、"reload"、"refresh"。HIG で "zoom" に当たったのは画面の拡大の3行（Option-Command-Hyphen、Option-Command-Equal sign、Option-Command-8）だけ、Apple サポートでは0件。Command-R は Apple サポートの「Finder and system shortcuts」にだけあり、"In some apps, such as Calendar or Safari" と書く（U1-20）。
- macOS の文書に、アプリのキーの一覧を出すキーと、全部のコマンドを並べる窓のキーが無い。探した場所は HIG の Keyboards と The menu bar、Apple サポートの 102650。検索語は "shortcut interface"、"list of shortcuts"、"all shortcuts"、"command palette"。当たったのは、HIG の visionOS の節の、Command を押し続けると出る "shortcut interface" だけ。
- macOS の文書に、コンテキストメニューを開くキー（Windows と Linux の Shift+F10 やメニューのキーに当たるもの）が無い。HIG の Keyboards と Apple サポートの 102650 を "Shift-F10"、"context menu"、"shortcut menu"、"contextual menu" で検索して0件。"F10" は HIG の F10 の行（"Varies"）の1件だけ。
- HIG の The menu bar の App、File、Edit、Format、View、Window、Help の表に、キーの列が無い（U1-14）。
- Microsoft の10頁に Ctrl+, が無い。探した場所は、Microsoft サポートの Windows のキーの頁と Microsoft Japanese IME の頁、Learn の「Keyboard accelerators」「Keyboard interactions」「Access keys」、UX ガイドの「Keyboard」、旧版の2頁、Style Guide の2頁。検索語は "Ctrl+,"、"Ctrl + ,"、"comma"（語として）、"Preferences"、"Options"。"comma" で当たったのは Windows キー+comma（デスクトップをのぞく）と、書き方の決まり（comma を綴る、Ctrl+Shift+comma）だけ。"Preferences" は0件。"Options" で当たったのは、アクセスキー（メニューの項目の下線の文字）の表の Options の行（UX ガイドでは O）と、設定の画面や項目の名前で、設定を開くショートカットキーの行は無かった。
- Microsoft の文書に、アプリの全画面の一般のキーが無い。上の10頁のうち "F11" は Windows のキーの頁に2件（Windows 11 と Windows 10 のタブのエクスプローラーの "Maximize or minimize the active window"）と UX ガイドに1件（標準でない割り当てに勧める Shift+F11）。"full screen" と "full-screen" は Windows のキーの頁にだけ5件（Ctrl+F4 の説明2件、Windows キー+Shift+Enter の UWP、Windows キー+PrtScn の画面全体の取り込み、Windows 10 のタブの Windows キー+Z）、"fullscreen" は0件。
- Microsoft の文書に、終了のキーとしての Ctrl+Q が無い。Windows のキーの頁では Windows キー+Ctrl+Q（Quick Assist）の2件、UX ガイドでは覚えやすいキーの例（"Ctrl+Q for Request"）の1件。アプリの終了に当たるのは Alt+F4（U2-3、U2-8）。
- 今の Microsoft サポートの Windows のキーの頁に、メニューのキー（Application キー）の項目が無い。検索語は "Menu key"、"Application key"、"context menu key"。Application キーがショートカットメニューを出すと書くのは旧版の2頁（U2-20、U2-21）。
- 今の Microsoft Writing Style Guide の2頁に、修飾キーの順を決める文が無い。検索語 "order" で0件。
- GNOME の HIG に全画面のキーが無い。.rst 55 ファイルを "F11"、"fullscreen"、"full screen"、"full-screen" で検索し、当たったのはツールチップの例の1ファイル（source/patterns/feedback/tooltips.rst L30-31）だけ。GNOME Help の既定の一覧では "Toggle fullscreen mode" が Disabled、schema の toggle-fullscreen は空（U3-12、U3-14）。
- KDE の HIG に、キーだけを扱う頁が無い。https://develop.kde.org/hig/keyboard_shortcuts/ と https://develop.kde.org/hig/keyboard/ は 404。目次（https://develop.kde.org/hig/）の HTML に "keyboard" と "shortcut" の語は0件。目次のリンクから getting_input、accessibility、layout_and_nav、powerful_when_needed の4頁を開き、キーの割り当てに触れていたのは layout_and_nav と powerful_when_needed だけだった（accessibility はキーボードだけで操作できるかの確認の仕方を書く）。同じ版の content/hig/text_and_labels.md は、ラベルの長さの例（"Configure Keyboard Shortcuts"）と、キーボードの利用者にもツールチップを出すことに触れるだけ。KDE Plasma の窓の管理（KWin）とシステム全体のキーの既定は読んでいない。
- 全部のコマンドを並べて検索する窓（コマンドパレット）のキーは、読んだ OS の指針のどれにも無い。検索語は "command palette"、"command bar"、"all commands"、"find action"、"search for actions"。当たったのは WinUI のツールバーの部品 CommandBar（Learn の「Keyboard accelerators」「Keyboard interactions」「Access keys」）だけ。
- WebView2 の9頁に、頁の JavaScript の keydown と preventDefault() の記述が無い（U5-11）。Ctrl+Shift+I は DevTools の解説の頁にだけ出る（U5-12）。
- WebKitGTK の文書に、キーの割り当ての記述が無い。API 4.1（2.42.5、HTML 1195 ファイル）と API 6.0（2.54.4、HTML 1191 ファイル）を、当たったファイルの数で数えた。"shortcut" は 0 と 1（6.0 の WebExtension.get_has_commands。拡張機能のコマンドの話）、"keybinding" は 0 と 0、"key binding" は 2 と 0、"accelerator" は 2 と 0、"key-press" は 2 と 0（どれも 4.1 の WebView と WebViewBase の頁にある、GtkWidget から受け継いだシグナルの説明）、"Ctrl" と "Control+" と "F12" と "preventDefault" はどちらも 0。"keyboard" は 7 と 9 ファイルで、受け継いだシグナルの説明、キャレットでの閲覧（enable-caret-browsing）、入力のヒント（InputHints）、ContextMenu.get_event（U6-3）、修飾キーを押したときの新しい窓の扱い（PolicyDecisionType）、6.0 の拡張機能のコマンドとリモートの Inspector の頁だった（U6-11〜U6-13）。
- macOS の WKWebView が先に取るキーは調べていない。Tauri、wry、tao、muda のソースも読んでいないので、これらが窓やウェブビューのキーをどう設定するかはこの文書に無い。
