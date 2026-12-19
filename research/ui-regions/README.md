# ui-regions — 作業画面の領域の役割と、操作の置き場所

将棋・チェスの GUI と IDE が、画面をどの領域に分け、盤や局面に効く操作をどこに置いているかの事実。方針は書かない。
規律と証拠の等級は `research/README.md` に従う。本文は [`ide-and-shogi-guis.md`](ide-and-shogi-guis.md)（VS Code・ShogiHome・ShogiGUI）と
[`chess-guis.md`](chess-guis.md)（Lichess・En Croissant・ChessBase）。試す盤の入口は [`../trial-entry/`](../trial-entry/) が持つ。

- 取得日: **2026-12-19**
- 取り方: OSS と公式文書は版を固定して読んだ。閉じた実装は公式のマニュアル・ヘルプの文面。**どれも動かしていない。**
- 版は各ファイルの冒頭の表にある
- 判定に使った主張14件は、文脈を持たない別の読み手が出典を開いて確かめた（合っている13件、誤り1件。誤りの1件は `chess-guis.md` に `[反証]` と書いた）

## 問い

1. 画面をどの領域に分け、各領域に何を置いているか
2. 盤の向き・局面の編集など、盤と局面に効く操作をどこに置いているか
3. 領域ごとに置くもの・置かないものを決めた文書があるか

## 引用元のライセンスと著作権者

| 対象                    | ライセンス / 権利                 | この調査での扱い                                                                 |
| ----------------------- | --------------------------------- | -------------------------------------------------------------------------------- |
| VS Code の公式文書      | `microsoft/vscode-docs` の `LICENSE` に従う | 識別のための短い文を引く                                                |
| ShogiHome               | MIT。Copyright (c) Kubo Ryosuke   | パスと事実の要約。コードは逐語で載せない                                         |
| Lichess（lila）         | AGPL-3.0                          | **コードは逐語で載せない。** パスと事実の要約、画面の短い文言を識別のために引く |
| En Croissant            | GPL-3.0                           | 同上                                                                             |
| ChessBase・ShogiGUI     | 閉じた製品。著作権は各社・各作者  | メニュー・機能の名前を識別に要る範囲で引く                                       |

## 失効条件

- VS Code の UX ガイドライン（Panel・Sidebar・Toolbars の頁）が変わったとき
- ShogiHome の盤の枠の中の操作欄（`ControlPane`）の置き場が変わったとき
- En Croissant の `BoardControls` の置き場か、Lichess の分析盤のメニューが変わったとき
