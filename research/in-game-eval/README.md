# in-game-eval — 対局の最中にエンジンの思考をどう見せるか

**将棋とチェスの GUI が、対局の最中にエンジンの評価値・読み筋・評価値のグラフをどう見せるか**の事実。方針は書かない。
規律と証拠の等級は `research/README.md` に従う。本文は [`shogi.md`](shogi.md) と [`chess.md`](chess.md)。

- 取得日: **2026-12-12**
- 取り方: OSS はソースを `gh api` で版を固定して読んだ（クローンしていない）。閉じた実装は公式のマニュアル・ヘルプの文面と写真だけ。
  **どれも動かしていない。** 問い合わせ・アカウント作成はしていない
- 既にある記録と重ねない。ShogiHome の思考の可視化の棚卸しは `research/shogihome/feature-catalog.md` の 6.5 節（古い版）、
  将棋所・ShogiGUI の読み筋のコメントの書式は `research/other-guis/game-play.md`、lichess・chess.com の終局の知らせ方は `research/game-over/`

## 問い

- **E1** 対局の最中に、エンジンの何を見せるか（評価値・勝ちの見込み・読み筋・深さ・ノード数）
- **E2** どこに見せるか（タブ・パネル・盤の脇・評価値のバー・盤の上の矢印）
- **E3** 評価値のグラフを対局の最中に描くか。縦軸、符号の向き、どのエンジンの値を描くか
- **E4** 対局の種類（人対エンジン、エンジン同士、人対人）で見せるものが変わるか
- **E5** 人がエンジンと指しているとき、相手のエンジンの評価値と読み筋を隠すか。隠す設定と既定
- **E6** 消費時間のグラフを持つか、対局の最中に見えるか
- **E7** 終局の後に、対局中の評価値が見えるか。保存した棋譜を開き直したとき、コメントの評価値からグラフに戻るか

## 版

将棋:

- ShogiHome（`sunfish-shogi/shogihome`）: `dd807c9495edd1ba460de607df72b1a6513e803a`（取得日の `main`。コミット日 2026-12-11）。ソース
- lishogi（`WandererXII/lishogi`）: `06f60af276e0595f29361c04826b5a4b3792da4a`（取得日の `master`。コミット日 2026-12-10）。ソース
- 将棋所: `http://shogidokoro2.stars.ne.jp/usage.html` と `download.html`（配布の最新 5.7.0、2025/06/14）。写真 `images/ViewPref.png` `images/Graph.png`
- ShogiGUI: `https://shogigui.siganus.com/manuals/graph.html` と `download.html`（配布の最新 0.0.8.8、2026/7/1）。`https://sites.google.com/site/shogigui/マニュアル/` 配下（埋め込みの表は `data-code` を展開して読んだ）
- Kifu for Windows: `http://kakinoki.o.oo7.jp/` のトップ（更新 2026/07/27、V7.81 は 2025/5/24）と `Kifuw7.htm` `Kifuw.htm` `KifuwInt.htm` `kifuwqa.htm`

チェス:

- lichess（`lichess-org/lila`）: `e428821cab971535cec5f981bb4acb2a9b746ea4`（取得日の `master`）。ソース。`research/game-over/` の版とは違う
- chess.com: 公式ヘルプ `https://support.chess.com/en/articles/` の 8614091（頁の日付 2026-08-18）、8584089（2026-09-25）、8379354（2026-02-10）、8583921（2025-07-23）、8646920（2025-07-29）
- Arena: `http://www.playwitharena.de/`（Windows 3.5.1 は 2015-12-19、Linux 3.10beta）。同梱の readme とトップのスクリーンショット。**説明書（CHM）は開けなかった**
- cutechess（`cutechess/cutechess`）: `5e84232be4546aaedc9d87a96c91867a1da06ada`（`research/other-guis/cutechess.md` と同じ版）。ソース
- En Croissant（`franciscoBSalgueiro/en-croissant`）: `8f9e5c0efce43f8d9a15f4efa296f06fb3f80c20`（0.16.1）。ソース
- Nibbler（`rooklift/nibbler`）: `772a0235fc3151fc2f78287ab41dd24c31b6051d`（package.json 2.5.9）。ソース

## 引用元のライセンスと著作権者

- ShogiHome: MIT。Copyright (c) 2022 Kubo Ryosuke。識別子と画面の短い文言を引く
- lishogi・lichess: AGPL-3.0。cutechess・En Croissant・Nibbler: GPL-3.0。**コードは逐語で載せない。** パスと事実の要約、識別子と画面の短い文言だけ
- 将棋所・ShogiGUI・Kifu for Windows・Arena・chess.com: 閉じた実装。著作権は各作者・各社。公式の文面を識別に要る範囲で短く引く

## 失効条件

- ShogiHome: `renderer/view/tab/EvaluationChart.vue`、`renderer/store/index.ts` の `updateUSIInfo` と `candidates`、`common/settings/app.ts` に思考を隠す設定が入ったとき
- lichess・lishogi: `ui/round` に ceval の表示が入ったとき、`ui/analyse/src/ctrl.ts` の対局中のエンジンの禁止が変わったとき
- 将棋所・ShogiGUI: 表示設定・対局設定の「思考を表示する／非表示」の項目が変わったとき
