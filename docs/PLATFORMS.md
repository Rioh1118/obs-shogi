# 対応する OS

ObsShogi を実行できる OS とバージョン、対応しない OS、バージョンの下限を決定している要素を記載する。下限を変更する場合は、先にこの文書を変更してから、設定を変更する。

この文書の「実機」は仮想マシンでもコンテナでもないコンピューターである。

## 対応する OS とバージョン

- macOS: 11（Big Sur）以降。Safari を 16.4 以降に更新していること。インストーラーは `.dmg` である（Apple シリコン、Intel）
- Windows: 10 と 11（64ビット）。インストーラーは `-setup.exe` と `.msi` である（x64）
- Linux: glibc 2.35 以降で、WebKitGTK 4.1 をインストールして更新している環境（例: Ubuntu 22.04 以降、Debian 12 以降）。インストーラーは `.AppImage`、`.deb`、`.rpm` である（x86_64）

macOS 13.3 以降には最初から Safari 16.4 以降がインストールされている。macOS 11 と macOS 12 では「ソフトウェアアップデート」から Safari を更新する。

確認している範囲は OS ごとに異なる。

- macOS: 開発と画面の確認を、開発者の macOS で実行している。Rust のテストの全部も、開発者の macOS で実行する。CI（`.github/workflows/ci.yml`）には macOS のジョブがない。Apple シリコンと Intel のビルドは、リリースのワークフロー（`.github/workflows/release.yml`）が、リリースのときと、依存関係などのファイルを変更した PR で実行する
- Windows: CI はビルドと、Rust のテストの一部を実行する。実機では確認していない
- Linux: CI は Rust のテストの全部と、TypeScript のテストを実行する。TypeScript のテストは Node.js で実行するので、WebKitGTK での画面の動作は確認しない。Linux のアプリのビルドは、リリースのワークフロー（`.github/workflows/release.yml`）だけが実行する。CI の Windows のビルドは、インストーラーを作成しない。実機では確認していない

## 対応しない OS

- macOS 10.15 以前: Safari 16.4 が提供されていない
- Windows 7、8、8.1: Rust 1.78 以降でビルドしたプログラムは、Windows 10 以降を必要とする
- 32ビットの Windows と Linux: インストーラーを作成していない
- ARM の Windows と Linux: インストーラーを作成していない。対応する OS を決定した時点の確認では、UTM の Windows 11 ARM で、x64 のインストーラー（v0.4.0）のアプリがエミュレーションで起動して、エンジンの検討も動作した。この文書の作成では確認していない。ARM の実機で確認した記録はない
- WebKitGTK 4.0 だけをインストールできる Linux（例: Ubuntu 20.04）: Tauri v2 は WebKitGTK 4.1 を必要とする

## 下限を決定している要素

下限は次の3つの要素のうち、最も新しいバージョンを要求する要素で決定する。下限を変更する場合は、理由をこの3つの要素のどれかで記載する。

### WebView のバージョン（macOS と Linux）

画面は OS の WebView が描画する。macOS の WebView は Safari と同じ WebKit を使用する。画面のコードが要求するのは Safari 16.4 に相当するバージョンである。

- 最も新しいバージョンを要求しているのは、ビルドの出力の対象である。`vite.config.ts` は `build.target` を指定していないので、Vite の既定の対象（`safari16.4` を含む）を使用する
- CSS のサブグリッドとコンテナクエリは Safari 16.0 を、JavaScript の `structuredClone` は Safari 15.4 を要求する
- Linux の WebKitGTK には API のバージョン（4.1）とは別に、リリースのバージョン（2.x）がある。Safari 16.4 に相当するのは 2.40 以降と推測している
- Windows の WebView2 は自動で更新されるので、下限を決定する要素にならない

現在の画面のコードには、Safari 16.4 より新しいバージョンを要求する記載のうち、適用されない場合に、配置または表示する範囲が変わる記載が3種類ある。

- `round()` に `%` と長さの両方を渡す記載（Safari 17.2。`round()` そのものは 15.4）: 候補手の表、定跡のビューの指し手の表、検討盤の指し手の一覧の高さである（`CandidateTable.scss`、`BookTable.scss`、`TrialList.scss`）
- `popover` 属性（Safari 17.0）: ファイルツリーの名前のツールチップである（`src/widgets/file-tree/ui/NameTooltip.tsx`）
- `safe center`（Safari 17.6）: 5つの SCSS のファイルにある（`AppLayout.scss`、`StartScreen.scss`、`WelcomeScreen.scss`、`ErrorFallbackBody.scss`、`TrendView.scss`）

`text-wrap: balance`、`scrollbar-width`、`scrollbar-color` も使用している。Safari 16.4 が対応しているかどうかは確認していない。適用されない場合も、配置は変わらない。

macOS 11 と、Safari を 17.6 より前のバージョンから更新していない macOS 12 には、適用されない記載がある。下限を上げるか、代わりの記載を追加するかは、決定していない。

### Rust が対応する OS（Windows）

Rust 1.78 以降は Windows 10 以降を必要とする。ツールチェーンのバージョンは `rust-toolchain.toml` で固定している。

### ビルドを実行する OS（Linux）

インストーラーは `ubuntu-22.04` でビルドする（`.github/workflows/release.yml`）。Ubuntu 22.04 の glibc（2.35）より古い glibc の環境では、起動しない。

### 出典

- Safari 16.4 が macOS 11 と macOS 12 にも提供されたこと: [Safari 16.4 Release Notes](https://developer.apple.com/documentation/safari-release-notes/safari-16_4-release-notes)
- Rust の Windows の下限: [Updated baseline standards for Windows targets](https://blog.rust-lang.org/2024/02/26/Windows-7/)
- Tauri v2 が WebKitGTK 4.1 に移行したこと: [Migration to webkit2gtk-4.1 on Linux port](https://v2.tauri.app/blog/tauri-2-0-0-alpha-3/)
- `round()` に `%` と長さの両方を渡す記載に対応したバージョン: MDN の互換データ（`css/types/round.json` の `mixed_type_parameters`）

Safari、Rust、glibc、WebKitGTK のバージョンの数値と、インストーラーの種類は、下限を決定した時点の調査の結果である。この文書の作成では、出典を取得して確認していない。コードと設定で確認したのは、機能を使用している箇所、`vite.config.ts`、`rust-toolchain.toml`、ワークフローの設定である。

## macOS の下限の設定

`src-tauri/tauri.conf.json` に `bundle.macOS.minimumSystemVersion` の指定がないので、Tauri の既定の値（10.13）で配布している。Intel のインストーラーは macOS 10.13 から 10.15 にもインストールできる。Apple シリコンのインストーラーのアプリは macOS 11 以降だけで動作する。

対応しないバージョンで発生する問題は、バージョンによって異なると推測している。確認していない。

- macOS 10.15（最後の Safari は 15.6）: サブグリッドとコンテナクエリが適用されないで、配置が崩れる
- macOS 10.14（最後の Safari は 14.1）: `structuredClone` がないので、棋譜を開けない
- macOS 10.13（最後の Safari は 13.1）: ビルドの出力の構文（例: `??=`）を構文解析できないので、画面を表示しない

`minimumSystemVersion` を追加する場合は、アプリの中の更新によって、古い OS の利用者のアプリが起動しなくなることに注意する。updater プラグイン（`tauri-plugin-updater`）は OS のバージョンを確認しないで、新しいバージョンをインストールする。下限を上げたバージョンが配信されると、下限より古い OS の利用者はアプリを起動できなくなって、次の更新も受け取れない。下限を上げる前に、対応しなくなる OS の利用者に告知する。

## 確認していない範囲

開発と画面の確認は macOS だけで実行している。次の範囲は CI でも確認していない。

- Windows と Linux の実機での動作（アプリの起動、エンジンの起動、ワークスペースの監視、アプリの中の更新）
- Windows での、Rust のテストの大部分。CI の Windows のジョブ（`windows-tests`）が実行するのは、`fs` クレートのテストの全部と、他のクレートのライブラリのテストのうち、名前に `windows` または `plain_spelling` を含むテストだけである。エンジンのプロセスを起動するテストは、Unix だけで実行する
- macOS での、TypeScript と Rust のテスト。開発者の macOS だけで実行している。開発者の macOS で検証しない PR（Dependabot の PR など）は、マージの前に、手元で `npm run verify:rust` を実行する
- Windows の WebView2 と、Linux の WebKitGTK での、キーの操作（`docs/spec/features/keybindings.md`）
- `.deb` と MSI のメタデータの、日本語の文字コードの処理は確認していない。そのため、`src-tauri/Cargo.toml` の `description` は英語で記載している

## 実機で確認する動作

OS によって異なる動作のうち、実機で確認していない動作の一覧である。実機で確認した場合は、結果（発生した、または発生しなかった）と、OS とバージョンを、その行に記載する。発生した問題には不具合の Issue を作成する。仮想マシンとコンテナでの確認は環境を記載して、実機の確認と区別する。

### コードが対応している動作

次の8つの問題のうち、更新の適用の問題を除いた7つは、対応する前のバージョン（v0.4.0、または `main` のコミット `d45f78ef`）で確認された問題である。確認した環境は UTM の Windows 11 ARM（x64 のエミュレーション）と、Docker の Ubuntu 22.04（Xvfb）である。現在のコードは次のとおりに対応している。この文書の作成では、問題の発生と、対応した後の動作を、Windows と Linux で確認していない。

- Windows で、エンジンを起動するたびに、コンソールのウィンドウが開く問題: エンジンのプロセスを `CREATE_NO_WINDOW` を指定して起動する（`src-tauri/src/engine/process.rs`）
- Windows で、更新を適用すると、ウィンドウを閉じる前の確認を実行しないでアプリが終了して、保存していない入力が失われる問題: 適用の前に、ウィンドウを閉じる前の確認と同じ対象を検査する（`docs/spec/screens/system-dialogs.md` の「更新の通知」）。この問題は、updater プラグイン（`tauri-plugin-updater`）のコードから推測した問題である。プラグインは、Windows では、インストーラーを起動した後に `std::process::exit(0)` でアプリを終了する。対応する前のバージョンでも、実行して確認していない
- Windows と Linux で、右クリックで WebView の既定のメニューが表示されて、ページを読み込み直せる問題: 入力欄の外では既定のメニューを表示しない（`docs/spec/screens/app-layout.md` の「右クリック」）
- Windows で、開いている棋譜を、ファイルツリーの別のフォルダの棋譜の行にドラッグすると、移動した棋譜が閉じる問題: 移動先のフォルダのパスを区切り文字を変更しないで作成する（`src/widgets/file-tree/lib/dnd.ts` の `parentDir`）
- Windows で、`subst` のドライブをワークスペースにすると、棋譜を開けない問題: 設定を読み込む時点で、ファイルツリーが走査するパスと同じ、解決した後のパスに変換する（`docs/spec/screens/settings.md`）。ネットワークドライブでは確認していない
- Linux で、ワークスペースの監視を開始できない場合（inotify の上限）に、通知を表示しないで、アプリの外で追加した棋譜が、ワークスペースを開き直すまで局面検索に表示されない問題: 通知を表示して、ウィンドウにフォーカスが戻った時点で、ファイルツリーと索引を取得し直す（`docs/spec/screens/file-tree.md` の「監視が動作していない場合」）
- Linux で、名前が UTF-8 ではない棋譜を開く操作、名前の変更、削除が、ファイルがない場合と同じメッセージで拒否される問題: 名前の文字コードを読み取れないことを通知して拒否する（`docs/spec/screens/file-tree.md` の「名前が UTF-8 ではない項目」）
- Windows と Linux で、最大化している間も、最大化のボタンの表示が変わらない問題: 最大化している間は、ボタンの名前とアイコンを変更する（`docs/spec/screens/app-layout.md` の「ウィンドウの操作のボタン」）。Windows 11 のスナップの一覧は表示されない

### コードが対応していない動作

コードを読んで、発生すると推測している問題である。どの環境でも確認していない。

- macOS 11 と macOS 12（Safari 16）: ファイルツリーの名前のツールチップ（`popover` 属性）が非表示にならないで、ファイルツリーの末尾に空の要素が表示される
- macOS 11 と macOS 12（Safari 17.2 より前）: 棋譜の指し手の一覧、候補手の表、定跡のビューの指し手の表、検討盤の指し手の一覧の高さの指定が適用されないで、長い一覧の末尾が表示されない
- macOS 11 と macOS 12（Safari 17.6 より前）: `safe center` の指定が適用されない。適用されない場合の表示は確認していない
- 全部の OS: ネットワークのフォルダ（NFS、SMB、sshfs）をワークスペースにすると、他のコンピューターで追加した棋譜が、ワークスペースを開き直すまで、ファイルツリーにも局面検索にも表示されない。監視は作成できるので、監視が動作している状態として扱って、ウィンドウにフォーカスが戻った時点の取得も実行しない
- macOS 13 以前と Windows: iCloud Drive の「Mac ストレージを最適化」、または OneDrive のファイル オンデマンドで、内容をダウンロードしていない棋譜が、ファイルツリーに表示されない（macOS 13 以前では、ファイルの名前が `.a.kif.icloud` の形式になる）。または、局面検索の索引を作成する処理が、全部の棋譜をダウンロードさせる
- Windows: 他のアプリが棋譜を開いている間、または、保存の直後に索引の処理が同じ棋譜を読み取っている間に保存すると、ファイルの置き換え（rename）が失敗して、「読み書きに失敗しました」と通知する
- Windows: 必要な DLL（例: Visual C++ のランタイム、CUDA）がないエンジンを起動するたびに、OS の「システム エラー」のダイアログが表示される
- 全部の OS: アプリが異常終了すると、標準入力が閉じても終了しないエンジンのプロセスが残る。アプリのプロセスが終了した場合に、エンジンのプロセスを終了させる処理がないためである。Unix ではエンジンを別のプロセスグループで起動している。Windows ではジョブオブジェクトを使用していない
