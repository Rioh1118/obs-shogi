# エンジンの測定の記録

USI エンジンのプロセスにコマンドを送って、エンジンが返した行と、返すまでの時間を記録するディレクトリである。事実だけを記録する。方針は記録しない（`research/README.md`）。

測定の結果は `usi-measurements.md` に記載している。測定のデータと、測定に使用したスクリプトは `raw/` にある。

このディレクトリは、他のプロジェクトのソースコードを引用していない。記録しているのは、エンジンが返した行である。

## 測定したエンジン

エンジンは3つである。エンジンの実行ファイルの名前は `raw/measure-lib.py.txt` の `ENGINES` にある。データでの名前と、エンジンの情報の `id name` は次のとおりである。

- `yaneuraou-v830`: `YaneuraOu NNUE V8.30Git 64APPLEM1 TOURNAMENT`
- `yaneuraou-v900`: `YaneuraOu NNUE V9.00Git 64APPLEM1 TOURNAMENT`
- `zermelo`: `ZERMELO`

3つのエンジンが `usi` コマンドに返した行は、`src-tauri/tests/fixtures/usi/` の `yaneuraou-v830.usi.txt`、`yaneuraou-v900.usi.txt`、`zermelo.usi.txt` にある。Rust のテストが、この3ファイルをフィクスチャとして使用する。

対局の規則に関係するオプションは、やねうら王の2つのバージョン（V9.00Git と V9.90DEV）で記録した（`raw/usi-options-v900.txt` と `raw/usi-options-v990dev.txt`）。V9.00Git の記録は、`src-tauri/tests/fixtures/usi/yaneuraou-v900.usi.txt` と同じ内容である。

## 測定の条件

`raw/measure-lib.py.txt` の `boot` 関数が、エンジンを起動して、次の順序でコマンドを送る。

1. `usi` を送って、`usiok` を待つ
2. エンジンの情報に `Threads` がある場合は、`Threads` を1にする
3. `USI_Hash` を64にする
4. 評価関数のパスを送る。オプションの名前は、やねうら王が `EvalDir`、zermelo が `EvalFile` である
5. エンジンの情報に `USI_OwnBook` がある場合は、`USI_OwnBook` を `false` にする
6. `isready` を送って、`readyok` を待つ
7. `usinewgame` を送る

測定の項目ごとに、エンジンのプロセスを起動し直している（`raw/measure-cases.py.txt` の `case` 関数）。前の項目で発生した異常な状態を、次の項目に引き継がないためである。時間は、コマンドを送った時点から、条件に一致する行を読み取った時点までである。単位はミリ秒で、小数点以下1桁に丸めている。

測定した OS のバージョンと、ハードウェアの型番は、データに記録がない。やねうら王の実行ファイルの名前と `id name` には `APPLEM1` がある。`raw/` の測定のデータとスクリプトの10ファイルを git に追加した日付は 2026-10-31、オプションの2つのファイルを追加した日付は 2026-12-09 である。

## `raw/` のファイル

- `measure-lib.py.txt`: エンジンを起動する処理と、行を待つ処理である。他の3つのスクリプトが、`measure_engine.py` の名前で読み込む。末尾の `main` 関数は、1つのプロセスに全部の項目を順に送る。`main` 関数の結果のファイルは、このディレクトリにない
- `measure-cases.py.txt`: 項目ごとにプロセスを起動し直して測定する。`yaneuraou-v830.json`、`yaneuraou-v900.json`、`zermelo.json` を出力した（スクリプトの中の出力先の名前は `<名前>.2.json` である）
- `measure-combined.py.txt`: `go` コマンドに2つ以上の制限を指定して測定する。`combined.json` を出力した（スクリプトの中の名前は `measure4.json` である）
- `measure-recovery.py.txt`: 詰み探索、`stop` を送らないで送った `go`、`isready` の後の `MultiPV`、標準入力を閉じた場合を測定する。`recovery.json` を出力した（スクリプトの中の名前は `measure3.json` である）
- `boot.json`: `usi` から `usiok` までの時間、`isready` から `readyok` までの時間、`option` の行の数、`usiok` の前に返した行のうち `id`、`option`、`usiok` 以外の行、`readyok` の前にエンジンが返した行である。出力したスクリプトは、このディレクトリにない。項目の名前は `measure-lib.py.txt` の `boot` 関数が返す値と同じである
- `yaneuraou-v830.json`、`yaneuraou-v900.json`、`zermelo.json`: エンジンごとの、12の項目の結果である
- `combined.json`、`recovery.json`: 上の2つのスクリプトの結果である
- `usi-options-v900.txt`、`usi-options-v990dev.txt`: やねうら王の2つのバージョンが `usi` に返した行である。`id name` は `YaneuraOu NNUE V9.00Git 64APPLEM1 TOURNAMENT` と `YaneuraOu(tournament128-cl4) NNUE V9.90DEV 64APPLEM1 TOURNAMENT` である

スクリプトとデータの中のパスは、`<ai_root>` に置き換えている。

## 測定していない条件

- 3つのエンジン以外のエンジン
- `Threads` が2以上の条件
- 定跡を使用する条件（`USI_OwnBook` を `false` にしている）
