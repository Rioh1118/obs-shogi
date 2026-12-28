<div align="center">

<img src="./docs/images/icon_512x512.png" width="96" alt="ObsShogi のアイコン">

# ObsShogi

**棋譜のフォルダを開いて、棋譜を研究する将棋の GUI アプリ**

Windows / macOS / Linux

[公式サイト](https://obs-shogi.com/) ・ [使い方のガイド](https://obs-shogi.com/guide/) ・ [ダウンロード](https://obs-shogi.com/download/) ・ [よくある質問](https://obs-shogi.com/faq/)

[![最新のバージョンをダウンロード](https://img.shields.io/github/v/release/Rioh1118/obs-shogi?label=%E3%83%80%E3%82%A6%E3%83%B3%E3%83%AD%E3%83%BC%E3%83%89)](https://github.com/Rioh1118/obs-shogi/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](./LICENSE.md)

</div>

ObsShogi は将棋の棋譜を研究するデスクトップアプリです。棋譜を保存するフォルダ（ワークスペース）を1つ選択すると、その中の全部の棋譜を、フォルダの構成のままツリーに表示します。棋譜は通常のファイルとして保存するので、テキストエディタ、Git、ファイルの同期サービスでも扱えます。

インストールの方法と操作の説明は、公式サイトの[ガイド](https://obs-shogi.com/guide/)にあります。

> [!NOTE]
> 現在のバージョンは Beta です。ObsShogi は棋譜のファイルを直接書き換えます。重要な棋譜は、バックアップを作成してから使用してください。

## 機能

### ワークスペースの棋譜を管理する

- ツリーで、棋譜とフォルダの作成、名前の変更、移動、削除ができます
- 他のアプリでワークスペースのファイルを追加、変更、移動した場合も、ツリーと局面検索の索引に反映します
- 読み込みと保存ができる形式は、KIF、KI2、CSA、JKF です
- SFEN、または盤で駒を配置した局面から、新しい棋譜を作成できます
- 棋譜の情報（対局者、棋戦、日時など）とタグを、棋譜を作成した後に編集できます。棋譜検索は棋譜の情報、タグ、フォルダ名、ファイル名で棋譜を検索します

ガイド: [棋譜のフォルダを選ぶ](https://obs-shogi.com/guide/start/folder/) ／ [棋譜を開く・作る・取り込む](https://obs-shogi.com/guide/start/kifu-files/) ／ [局面を組んで、その局面から始まる棋譜を作る](https://obs-shogi.com/guide/kifu/position-edit/)

### ワークスペースの全体から局面を検索する

盤に表示している局面が、ワークスペースのどの棋譜の何手目にあるかを検索します。変化の中の局面も検索の対象です。

バージョン 0.5.1 での測定では、約4,400局（約42万局面）のワークスペースで、棋譜を読み込んで索引を作成する時間は 0.35 秒でした。検索1回の時間は全部の棋譜にある平手の開始局面でも 0.05 ミリ秒未満でした。測定の条件は次のとおりです。

- Apple M6（12コア）で、`src-tauri/benches/search_bench.rs` を1スレッドで5回実行した中央値です
- アプリは索引を並列に作成します。アプリでの時間には、索引をファイルに保存する時間が加わります

ガイド: [局面検索で、同じ局面の棋譜を探す](https://obs-shogi.com/guide/kifu/position-search/)

### 変化と指し手のコメントを記録する

棋譜の途中の局面で、棋譜と異なる手を指すと、変化として棋譜に記録します。指し手にコメントを記載できます。手の移動はキーボードで操作できます。キーの割り当ては、設定の「キーの割り当て」で変更できます。

ガイド: [手を指して、変化とコメントを残す](https://obs-shogi.com/guide/kifu/moves/)

### エンジンで検討する

- USI プロトコルに対応したエンジンを登録して、盤の局面を検討できます。候補手を複数表示できます
- 詰将棋エンジンを登録すると、盤の局面の詰みを探索できます
- 検討盤では、手番を渡した局面と、駒を移動して編集した局面を、棋譜に書き込まないで検討できます
- やねうら王の形式の定跡（`.db`、`.ybb`）を開いて、局面ごとに登録されている手を表示できます

ガイド: [将棋エンジンと評価関数を登録する](https://obs-shogi.com/guide/engine/register/)

### エンジンと対局する

先手と後手のそれぞれに、人またはエンジンを指定して、対局を始められます。対局の指し手は開いている棋譜ではなく対局ごとの棋譜に記録します。対局を投了または中断できます。

### 課題局面を保存する

後で調べる局面を課題局面として保存して、状態（未整理、研究中、資料、完了）とタグで分類できます。課題局面は棋譜ではなく局面に対応します。別の棋譜で同じ局面に到達した場合も、同じ課題局面として扱います。

ガイド: [課題局面に、あとで調べる局面を残す](https://obs-shogi.com/guide/kifu/study-positions/)

## インストール

[Releases](https://github.com/Rioh1118/obs-shogi/releases/latest) から、使用する OS のファイルをダウンロードしてください。新しいバージョンが公開されると、アプリが通知を表示して、アプリの中で更新できます。OS ごとのインストールの手順は公式サイトの[ダウンロード](https://obs-shogi.com/download/)にあります。対応する OS のバージョンは [`docs/PLATFORMS.md`](./docs/PLATFORMS.md) にあります。

OS ごとのファイルは名前の末尾で区別できます。

- Windows: `-windows-x64-setup.exe`、または `.msi`
- macOS: Apple シリコンは `-darwin-aarch64.dmg`、Intel は `-darwin-x64.dmg`
- Linux: `.AppImage`、`.deb`、`.rpm`

macOS 用のアプリは Apple の公証を受けていません。「壊れているため開けません」と表示された場合は、アプリをアプリケーションフォルダに移動した後に、「ターミナル」で次のコマンドを1回実行してください。

```bash
xattr -dr com.apple.quarantine /Applications/ObsShogi.app
```

## エンジンの設定

USI プロトコル（[将棋所の説明](https://shogidokoro2.stars.ne.jp/usi.html)）に対応したエンジンを使用できます。エンジンの実行ファイルと評価関数を1つのフォルダ（エンジンのフォルダ）に保存して、設定の「エンジン管理」でそのフォルダを選択します。次に、検討に使用するプリセットを作成します。フォルダの構成と登録の手順は、公式サイトの[将棋エンジンと評価関数を登録する](https://obs-shogi.com/guide/engine/register/)にあります。

## 今後の予定

特殊な手（投了など）を棋譜に挿入する機能と、定跡に書き込む機能を予定しています。現在の画面と機能の仕様は [`docs/spec/`](./docs/spec/README.md) にあります。

## 開発に参加する

Issue と PR の両方を歓迎します。研究で困ったこと、必要な機能、USI エンジンの使いにくい点の報告を、特に歓迎します。開発環境を準備する手順と、作業の手順は、[`CONTRIBUTING.md`](./CONTRIBUTING.md) にあります。公式サイトにも[開発に参加する](https://obs-shogi.com/contribute/)のページがあります。

## ライセンス

[MIT License](./LICENSE.md) です。

配布するバイナリは、同梱するフォント（OFL-1.1）などの第三者のソフトウェアを含みます。第三者のソフトウェアの著作権の表示とライセンスの本文は [`THIRD-PARTY-NOTICES.md`](./THIRD-PARTY-NOTICES.md) にあります。このファイルはアプリに同梱して配布しています。
