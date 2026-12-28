# USI エンジンの測定の結果

3つのエンジンにコマンドを送って、返した行と、返すまでの時間を測定した結果である。エンジン、測定の条件、データのファイルは `README.md` に記載している。

- 時間の単位はミリ秒である
- 表の「V8.30」と「V9.00」は、やねうら王の2つのバージョン（データでの名前は `yaneuraou-v830` と `yaneuraou-v900`）である
- この文書の事実は、全部 `[確定]` である。根拠は、`raw/` のデータと、`src-tauri/tests/fixtures/usi/` の3ファイルである。範囲は、節ごとに記載したエンジンとバージョンである。時間の測定は、`Threads` のオプションがあるエンジンでは、`Threads` が1の条件である

## 起動

`usi` を送ってから `usiok` を返すまでの時間と、`isready` を送ってから `readyok` を返すまでの時間である。1回ずつ測定した（`raw/boot.json`）。

| エンジン | `usiok` まで | `readyok` まで | `option` の行の数 |
| -------- | ------------ | -------------- | ----------------- |
| V8.30    | 34.9         | 1,364.5        | 38                |
| V9.00    | 3.2          | 430.5          | 39                |
| zermelo  | 201.3        | 312.0          | 15                |

3つとも、`usiok` の前に、`id`、`option`、`usiok` 以外の行を返さなかった。

`isready` から `readyok` までの間に、3つとも `info string` の行を返した。

- やねうら王の2つのバージョン: 評価関数のディレクトリと、読み込むファイルの名前。`USI_Hash` の初期化の開始と完了。定跡のファイル（`book/standard_book.db`）を読み込めなかったエラー。V9.00 はスレッドの数（`Using 1 thread`）も返した
- zermelo: 評価関数の読み込みについての4行（演算の方式、構造、重みの値の範囲）

## 制限を1つ指定した `go`

`position startpos moves 7g7f` の後に `go` を送って、`bestmove` を返すまでの時間を測定した（エンジンごとの JSON の `go_movetime` から `go_btime0_byoyomi` までの5項目）。待つ時間の上限は6秒である。

| 送った行                          | V8.30 | V9.00 | zermelo |
| --------------------------------- | ----- | ----- | ------- |
| `go movetime 1000`                | 999.7 | 999.5 | 971.4   |
| `go depth 5`                      | 0.7   | 2.9   | 2.3     |
| `go nodes 20000`                  | 34.7  | 27.0  | 21.9    |
| `go byoyomi 1000`                 | 101.5 | 101.6 | 971.3   |
| `go btime 0 wtime 0 byoyomi 1000` | 101.5 | 101.7 | 970.9   |

- `go depth 5`: 3つとも、`pv` がある最後の `info` の行の `depth` は5である
- `go nodes 20000`: `pv` がある最後の `info` の行の `nodes` は、V8.30 が 20,028、V9.00 が 20,010、zermelo が 17,858 である
- `go byoyomi 1000`: やねうら王の2つのバージョンは、約102ミリ秒で `bestmove` を返した。zermelo は約971ミリ秒で返した。`btime 0 wtime 0` を追加しても、3つとも時間は変わらなかった
- やねうら王の2つのバージョンのエンジンの情報には `NetworkDelay2`（初期値は 1120）がある。この測定では `NetworkDelay2` を変更していない。`go byoyomi 1000` の時間がエンジンによって異なる原因は、このデータでは確認できない

## 制限を2つ以上指定した `go`

`position startpos moves 7g7f` の後に送った（`raw/combined.json`）。待つ時間の上限は4秒である。

| 送った行                                | V8.30 | V9.00 | zermelo |
| --------------------------------------- | ----- | ----- | ------- |
| `go movetime 2000 depth 5`              | 1.3   | 2.4   | 2.8     |
| `go depth 40 movetime 500`              | 499.9 | 499.9 | 471.6   |
| `go nodes 20000 movetime 2000`          | 36.5  | 24.1  | 21.6    |
| `go nodes 20000 depth 40 movetime 2000` | 32.5  | 24.3  | 22.2    |
| `go infinite depth 5`                   | なし  | なし  | なし    |

- 3つとも、最初に到達した制限で `bestmove` を返した。`depth 5` と `nodes 20000` に到達した行の時間は、同じ制限を1つだけ指定した場合と同じ程度である
- `go infinite depth 5` には、3つとも4秒以内に `bestmove` を返さなかった。`pv` がある最後の `info` の行の `depth` は5である

## `go mate`

`go mate 2000` を送って、`checkmate` または `bestmove` で開始する行を待った。待つ時間の上限は5秒である。局面は2つである。

1つ目の局面は `8k/9/8P/9/9/9/9/9/K8 b G2r2b3g4s4n4l17p 1` である（`raw/recovery.json` の `go_mate`）。先手が `G*1b` を指すと、後手の玉が詰む。

| エンジン | 返した行                   | 時間 |
| -------- | -------------------------- | ---- |
| V8.30    | `bestmove G*1b`            | 5.3  |
| V9.00    | `bestmove G*1b`            | 3.2  |
| zermelo  | `checkmate notimplemented` | 1.0  |

2つ目の局面は `8k/9/8P/9/9/9/9/9/9 b G2r2b3g4s4n4l17p 1` で、先手の玉がない（エンジンごとの JSON の `go_mate`）。やねうら王の2つのバージョンは、`checkmate` と `bestmove` の行を返さないで出力を終了した（データの値は `EOF` である）。zermelo は 0.8 ミリ秒で `checkmate notimplemented` を返した。

3つとも、`go mate` に、詰みの手順を示す `checkmate` の行を返さなかった。

## 停止と終了

| 測定した時間                       | V8.30         | V9.00         | zermelo       |
| ---------------------------------- | ------------- | ------------- | ------------- |
| `stop` から `bestmove` まで（3回） | 0.1、0.1、0.1 | 0.1、0.1、0.1 | 1.0、1.1、1.1 |
| 探索中の `quit` から終了まで       | 10.6          | 4.6           | 4.6           |
| 標準入力を閉じてから終了まで       | 10.6          | 4.6           | 4.5           |

- `stop` は、`position startpos` と `go infinite` を送った1秒後に送った（エンジンごとの JSON の `stop_latency`）
- `quit` は、`go infinite` を送った 0.5 秒後に送った。3つとも終了コードは0である（`quit_while_searching`）
- 標準入力は、探索していない状態で閉じた（`raw/recovery.json` の `stdin_eof_exit_ms`）

## 探索中に、`stop` を送らないで次の `go` を送った場合

`position startpos` と `go infinite` を送った 0.5 秒後に、`stop` を送らないで、`position startpos moves 7g7f` と `go infinite` を送った。

2つ目の `go` の 0.5 秒後に、`stop`、`isready`、`quit` を順に送った結果は次のとおりである（`raw/recovery.json` の `overlap_stop`、`overlap_isready`、`overlap_quit_ms`）。

| 送ったコマンドと、待つ時間の上限 | V8.30        | V9.00        | zermelo |
| -------------------------------- | ------------ | ------------ | ------- |
| `stop`（`bestmove` まで5秒）     | 返さなかった | 返さなかった | 1.2     |
| `isready`（`readyok` まで3秒）   | 返さなかった | 返さなかった | 0.0     |
| `quit`（終了まで5秒）            | 終了しない   | 終了しない   | 4.6     |

- やねうら王の2つのバージョンは、2つ目の `go` の後に、3つのコマンドのどれにも応答しなかった。スクリプトは、プロセスを強制終了した
- 2つ目の `go` の後の1秒間に `bestmove` を返したかどうかも測定した（エンジンごとの JSON の `go_while_searching`）。やねうら王の2つのバージョンは返さなかった。zermelo は `bestmove` を1行返して、その後の `stop` にも `bestmove` を返した（0.8 ミリ秒）

## `MultiPV` を変更した場合

`info` の行の `multipv` の値を、3つの条件で記録した。zermelo は、エンジンの情報に `MultiPV` がないので測定していない。

| 条件                        | V8.30   | V9.00   |
| --------------------------- | ------- | ------- |
| 探索中に変更した後の2秒間   | 1、2、3 | 1       |
| `stop` の後の、次の `go`    | 1、2、3 | 1       |
| `isready` を送った後の `go` | 1、2、3 | 1、2、3 |

- 1行目と2行目: `go infinite` の 0.8 秒後に `setoption name MultiPV value 3` を送った。2秒後に `stop` を送って、`isready` を送らないで `go infinite` を送った（エンジンごとの JSON の `multipv_live`）
- 3行目: 起動した後に、`setoption name MultiPV value 3`、`isready`、`go movetime 1500` の順に送った（`raw/recovery.json` の `multipv_before_go`）
- V9.00 は、探索中に送った `MultiPV` の変更を、同じ探索にも、`isready` を送らないで送った次の `go` にも反映しなかった。探索していない状態で変更して `isready` を送った場合は、反映した。探索していない状態で変更して `isready` を送らない条件は、測定していない

## エンジンが受け付けない値

存在しない名前と、範囲の外の値を `setoption` で送って、0.4 秒の間に返した行を記録した（エンジンごとの JSON の `bad_values`）。

- `setoption name NoSuchOption value 1`
  - V8.30: `info string Error! : No such option: NoSuchOption`
  - V9.00: `No such option: NoSuchOption`（`info string` で開始しない行である）
  - zermelo: `info string setoption: 受理できない (未知の名前・範囲外・書式違い): name NoSuchOption value 1`
- `setoption name USI_Hash value 99999999999`
  - やねうら王の2つのバージョン: 行を返さなかった
  - zermelo: 存在しない名前の場合と同じ形式の `info string` の行
- 2つの `setoption` の後に `isready` を送ると、3つとも `readyok` を返した

評価関数のパスに、存在しないパス（`/nonexistent/path`）を送って、`isready` を送った（エンジンごとの JSON の `bad_eval`）。3つとも、`readyok` を返さないで出力を終了した。終了コードと、最後に返した行は次のとおりである。

- V8.30: 終了コードは1である。最後の行は `Error! : failed to read nn.bin` である
- V9.00: 終了コードは1である。最後の行は `Error! : failed to read nn.bin : FileNotFound` である
- zermelo: 終了コードは0である。最後の行は `info string 評価関数を読めないので起動を中止する` である

## 数値のオプションの範囲

エンジンの情報の、型が `spin` のオプションを、範囲の幅（`max` と `min` の差）で数えた。数えたファイルは `src-tauri/tests/fixtures/usi/` の3ファイルである。

| エンジン | `spin` の数 | 幅が 1,000 以下 | 幅が 1,000 を超える |
| -------- | ----------- | --------------- | ------------------- |
| V8.30    | 22          | 5               | 17                  |
| V9.00    | 22          | 5               | 17                  |
| zermelo  | 10          | 7               | 3                   |

- やねうら王の2つのバージョンで、幅が 1,000 以下のオプションは `MultiPV`、`SlowMover`、`BookIgnoreRate`、`BookPvMoves`、`FV_SCALE` である
- zermelo で、幅が 1,000 以下のオプションは `FV_SCALE`、`EvalPawnValue`、`DeclarationPointBlack`、`DeclarationPointWhite`、`DeclarationPiecesInZone`、`DeclarationBigPiecePoints`、`DeclarationSmallPiecePoints` である
- 幅が 1,000 以下でも、初期値が範囲の端に近いオプションがある。`SlowMover` は範囲が1から 1,000 で、初期値が 100 である。`DeclarationBigPiecePoints` は範囲が0から 1,000 で、初期値が5である

## 対局の規則に関係するオプション

やねうら王の V9.00Git（表の V9.00 と同じ `id name` である）と V9.90DEV に `usi` を送って、`usiok` までの行を記録した（`raw/usi-options-v900.txt` と `raw/usi-options-v990dev.txt`）。`option` の行は、V9.00Git が39行、V9.90DEV が40行である。

対局の規則に関係する次の2行は、V9.00Git と V9.90DEV で同じである。

```text
option name MaxMovesToDraw type spin default 0 min 0 max 100000
option name EnteringKingRule type combo default CSARule27 var NoEnteringKing var CSARule24 var CSARule24H var CSARule27 var CSARule27H var TryRule
```

- V9.00Git と V9.90DEV で同じ行には、引き分けの評価値（`DrawValueBlack` と `DrawValueWhite`。初期値は -2）、投了する評価値（`ResignValue`。初期値は 99999）、時間についてのオプション（`NetworkDelay` が 120、`NetworkDelay2` が 1120、`SlowMover` が 100）がある
- V9.00Git と V9.90DEV で異なる行は2つである。`MinimumThinkingTime`（初期値は 2000）の `min` は、V9.00Git が 1000、V9.90DEV が1である。V9.90DEV だけに `RoundUpToFullSecond`（型は `check`、初期値は `true`）がある
- 値の意味は、このデータでは確認できない。アプリが対局の規則をエンジンに送る要件は `docs/spec/features/game-play.md` の「今後の要件」の「規則」に記載している
