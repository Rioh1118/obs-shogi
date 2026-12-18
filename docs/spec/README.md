# 仕様書（spec）

**画面と機能について「いま何がそうなっているか」と「これから何を満たすべきか」を、
1つの読み物として並べる場所。**

`docs/state-transitions/` は状態とイベントの網羅表であって、画面の説明ではない。
issue は「直すこと」の集合であって、直っている部分を書かない。
その2つの隙間 —— **画面を開いたとき何ができて、何ができないのか** —— を埋めるのがここ。

## 章の分け方

| 章                                     | 何を置くか                                                   |
| -------------------------------------- | ------------------------------------------------------------ |
| [navigation-map.md](navigation-map.md) | 画面の全体像。ルート・モーダル・URL パラメータ・遷移の骨格   |
| `screens/`                             | **いま画面にあるもの**の仕様。実装が先にあり、後から書いた   |
| `features/`                            | **まだ画面に無いもの**の要件。要件が先にあり、実装はこれから |

`screens/` と `features/` の境目は「main に実装があるか」だけで引く。
未マージのブランチにあるものは `features/` に置き、**どのブランチに何があるか**を書く。
新しい仕様の起こし方は `/gl-kit:intake` が持つ（与件 → 調査 → 叩き台 → 状態遷移）。
このリポジトリでは間に次の工程が入る。外の標準に関わるなら `/survey`、見た目の方向は `obs-shogi-design-system`、既存の画面の作り直しは `/design-rework`、起票は利用者が呼ぶ `/spec-to-issues`。台帳の中身の移し先は `docs/OPERATING-MODEL.md` §1。

## 見本

骨格と部品の形は、問いに答える使い捨ての見本で決める。先に問いを1文で書く。

| 問い                 | 作るもの                                          |
| -------------------- | ------------------------------------------------- |
| どう見えるか         | 実物の値を使った HTML                             |
| 状態の持ち方でよいか | ボタンで状態を動かせる HTML。状態を画面に全部出す |
| 実データで成り立つか | 実エンジンの申告など、実物の入力を流した見本      |

部品の見本は状態を全部並べる（既定 / 値を変えた / 範囲の端 / 不正な値 / 無効 / 読み込み中 / 失敗）。並べてみて足りなかった状態は台帳の問いにする。
状態・非同期・外部プロセスがある仕様は `/gl-kit:state-transition-table` で `docs/state-transitions/<slug>.md` を作り、埋められないセルを仕様か台帳へ送る。

## 画面の一覧

すべての画面に仕様書がある状態を保つ。**新しい画面を足したらここに行を足す。**

### 常設の画面

| 画面                     | 仕様                                                 | 実体                                                            |
| ------------------------ | ---------------------------------------------------- | --------------------------------------------------------------- |
| 起動・ワークスペース選択 | [screens/boot.md](screens/boot.md)                   | `pages/BootRoute.tsx` `pages/StartScreen.tsx`                   |
| アプリのシェル           | [screens/app-layout.md](screens/app-layout.md)       | `pages/AppLayout.tsx` `widgets/dock/`（境界は「失敗の見せ方」） |
| ファイルツリー           | [screens/file-tree.md](screens/file-tree.md)         | `widgets/file-tree/`                                            |
| 盤・駒台・操作列         | [screens/board.md](screens/board.md)                 | `widgets/game-board/`                                           |
| 棋譜ストリーム           | [screens/kifu-stream.md](screens/kifu-stream.md)     | `widgets/kifu-stream/`                                          |
| 検討ペイン               | [screens/analysis-pane.md](screens/analysis-pane.md) | `widgets/analysis-pane/`                                        |
| 定跡ビュー               | [screens/book-view.md](screens/book-view.md)         | `widgets/book-view/` `entities/book/`                           |

### モーダル

| 画面                     | 仕様                                                               | `modal=` の値                             |
| ------------------------ | ------------------------------------------------------------------ | ----------------------------------------- |
| 局面検索                 | [screens/position-search.md](screens/position-search.md)           | `position-search`                         |
| 棋譜検索                 | [screens/file-search.md](screens/file-search.md)                   | `file-search`                             |
| 課題局面（一覧・登録）   | [screens/study-positions.md](screens/study-positions.md)           | `study-positions` / `study-position-save` |
| ファイル作成             | [screens/create-file.md](screens/create-file.md)                   | `create-file` / `sfen-kifu-create`        |
| 設定                     | [screens/settings.md](screens/settings.md)                         | `settings`                                |
| プリセット編集           | [screens/engine-preset-dialog.md](screens/engine-preset-dialog.md) | （URL を持たない）                        |
| 衝突・読み込み失敗・更新 | [screens/system-dialogs.md](screens/system-dialogs.md)             | （URL を持たない）                        |

## これからの機能

| 機能                                         | 仕様                                                                     | 追跡           | main にあるか                                          |
| -------------------------------------------- | ------------------------------------------------------------------------ | -------------- | ------------------------------------------------------ |
| 局面編集モード                               | [features/position-edit.md](features/position-edit.md)                   | #113 #289      | ある（#551。画面は `create-file.md`）                  |
| 検討盤（条件を変えて評価値を比べる）       | [features/trial-board.md](features/trial-board.md)                       | 未起票         | 無い                                                   |
| 棋譜メタデータの編集                         | [features/kifu-metadata.md](features/kifu-metadata.md)                   | #114 #289      | 無い（作成時のみ入力可）                               |
| 特殊な手の挿入                               | [features/special-moves.md](features/special-moves.md)                   | #115 #289      | 読むだけ。書けない                                     |
| 定跡（book）                                 | [features/book.md](features/book.md)                                     | #283 ほか      | 読むところと見る画面がある                             |
| 対局                                         | [features/game-play.md](features/game-play.md)                           | #532 ほか      | 第1（始める・指す・投了と中断・終局）の画面がある      |
| USI オプション・検討モード                   | [features/engine-options.md](features/engine-options.md)                 | #107 #110      | オプションの編集はある。**新しい要件は下の行へ移した** |
| エンジン設定と挙動の標準化                   | [features/engine-standardization.md](features/engine-standardization.md) | #502 #356 ほか | 一部。画面の語と止める条件が無い                       |
| 評価関数フォルダ                             | [features/eval-files.md](features/eval-files.md)                         | #743 #744      | ある（#743 #744）                                      |
| 詰み探索                                     | [features/mate-search.md](features/mate-search.md)                       | #745 #746      | ある（#745 #746）。詰将棋エンジンの実機では未確認      |
| キーの割り当て                               | [features/keybindings.md](features/keybindings.md)                       | #774 ほか      | ある（#787 #788 #789 #774）                            |
| 設定のタブとエンジンのフォルダ               | [features/settings-tabs.md](features/settings-tabs.md)                   | なし           | ある                                                   |
| 対局のエンジンの読みと、評価値の推移のビュー | [features/eval-view.md](features/eval-view.md)                           | なし           | 一部                                                   |

## 書き方

### `screens/` の節の順

**端だけが決まっている。**

- 冒頭は **目的** — 誰が何のために開くか。1〜2文
- 末尾は **いま満たしていないこと**（issue 番号つき）→ **これからの要件**（決まっているものだけ）

この2つを末尾に固定するのは、**そこに「無いもの」が書いてあるから**。
後ろに節を足すと「ここから先は未実装」の線が引けなくなり、
**書いていないことが「できる」と読まれる。**
`src/__tests__/specSectionOrder.test.ts` が見ている。

間は画面次第。ほとんどの画面は次の並びで足りる。

1. **出入口** — どこから来て、どこへ抜けるか
2. **画面構成** — 何がどこにあるか
3. **状態** — 画面が取りうる状態。表で書く
4. **操作と結果** — 押したら何が起きるか。表で書く
5. **失敗の見せ方** — 落ちたとき何が出るか。**出ないなら「出ない」と書く**

**足してよいのは、その画面が実際に持っている区切りだけ。**
タブを持つ画面はタブごと（`settings.md`）、
同じ `modal=` を分け合う画面は値ごと（`study-positions.md`）に節を立てている。
**節を足す代わりに画面を1枚と偽らないこと** —— 逆に、
1枚にまとめると目的が2つになるなら、それは別の仕様書に属している合図。

### `features/` の節の順

**画面がまだ無いので、上の順は使えない。** 代わりに次を必ず持たせる。

- 冒頭に**追跡する issue 番号**と、**main にあるか**の1行
- **いまどうなっているか** — 部分的にできることがあるなら、その境目
- **受入条件** — issue から引く。書き換えない
- **触ることになる画面** — `screens/` へのリンク
- **決まっていないこと** — `docs/OPEN-QUESTIONS.md` の問いへ繋ぐ
- **判断の軸** — `docs/PREMISES.md` のどの前提に乗っているか

在庫（未マージのブランチ）があるなら**どのブランチに何があるか**も書く。

### 守ること

- **`screens/` に書くパスと識別子は実在するものだけ。** これから作る置き場は `features/` に書き、
  `screens/` からはそこへリンクする（走査の範囲は `src/__tests__/docsSourcePaths.ts` が決める）。
  他実装の綴りをどうしても引くときは `src/__tests__/docsIdentifiers.ts` の免除へ、
  **なぜこちらのソースに無くてよいかを書けるときだけ**足す
- **誇張しない。** 「テストがある」「検証済み」は、実際にそのファイルを開いて確認してから書く
- **件数を断言するときは数えた値を書く。** 「多い」「ほとんど」で濁さない
- **無いものを「無い」と書く。** 復帰導線が無い、失敗が出ない、テストが無い、は仕様である
- **状態遷移表を二重に持たない。** `docs/state-transitions/` にある表はリンクする。
  そこに無い画面だけ、この中に小さい表を置く
- **画面の説明に実装の経緯を書かない。** どう変わってきたかは git log と PR にある

## 関係する文書

- `docs/state-transitions/` — 状態 × イベントの網羅表。**この spec の裏取り**
- `docs/decisions/` — 一方通行で、後から読むと驚く決定（ADR）だけ
- `docs/state-transitions/failure-surfacing.md`（通知の tier の割り当て）と `design-system/design_system/components/`（ボタンとダイアログ）は
  ほぼ全画面に効く
- `docs/PREMISES.md` — 機能を作る／作らない判断が乗っている前提
- `docs/OPEN-QUESTIONS.md` — まだ決めていないこと。`features/` の空欄はここに紐づく
- `docs/IDEAS.md` — 6週間以内に着手しないもの。**`features/` には置かない**
