# 特殊な手

棋譜の特殊な手（JKF の `special`）を読み取って表示する動作と、利用者が棋譜に特殊な手を追加する要件を記載する。利用者が追加する操作は実装していない。

利用者が特殊な手を追加する要件の優先順位の判断は `docs/PREMISES.md` の前提「将棋 AI の開発者の需要を取り込むことができる」と、`docs/OPEN-QUESTIONS.md` の「将棋 AI の開発者向けの機能の範囲」に依存している。

コードの場所は次のとおりである。特殊な手の定数は `src/entities/kifu/model/jkf.ts`（`JKFSpecial`）にある。表示する種類の一覧は `src/entities/kifu/api/parse.ts`（`SHOWN_SPECIALS`）にある。表示する名前は `src/shared/lib/shogi/notation.ts` と `src/entities/kifu/lib/readableMove.ts` にある。

## 関係する画面

- 棋譜の指し手の一覧（`docs/spec/screens/kifu-stream.md`）: 特殊な手を、指し手と同じ行に表示する
- 局面検索（`docs/spec/screens/position-search.md`）: 索引が特殊な手を含める
- 対局（`docs/spec/features/game-play.md`）: 終局した時点で、対局の記録の末尾に特殊な手を書き込む

## 現在の動作

### 表示する特殊な手

画面が表示する特殊な手は15種類である（`SHOWN_SPECIALS`）。

| `special` の値    | 表示する名前 |
| ----------------- | ------------ |
| `TORYO`           | 投了         |
| `CHUDAN`          | 中断         |
| `SENNICHITE`      | 千日手       |
| `TIME_UP`         | 時間切れ     |
| `ILLEGAL_MOVE`    | 反則負け     |
| `+ILLEGAL_ACTION` | 先手反則負け |
| `-ILLEGAL_ACTION` | 後手反則負け |
| `JISHOGI`         | 持将棋       |
| `KACHI`           | 勝ち宣言     |
| `HIKIWAKE`        | 引き分け宣言 |
| `MAX_MOVES`       | 最大手数     |
| `MATTA`           | 待った       |
| `TSUMI`           | 詰           |
| `FUZUMI`          | 不詰         |
| `ERROR`           | エラー       |

- 15種類にない特殊な手（例: 封じ手の `FUUJITE`、不戦勝の `FUSENSHO`、不戦敗の `FUSENPAI`）は表示しない。棋譜を読み込む時点で、手順をその手の直前で終了する。その手に付いている変化も表示しない。その手で開始する変化は、手がない変化になり（`cutAtHiddenSpecials`）、読み込みの最後に削除する（`sanitizeJkf`）。その変化より後の変化の番号は、1つずつ小さくなる
- 特殊な手の名前は指し手の表記と同じ関数（`readableMove`）が作成する。棋譜の指し手の一覧の行、分岐メニューの候補、局面検索の続きの手は、同じ文字列を表示する
- `JKFSpecial` が定数として定義しているのは8種類である（`TORYO`、`JISHOGI`、`SENNICHITE`、`TSUMI`、`FUZUMI`、`TIME_UP`、`CHUDAN`、`KACHI`）。アプリが棋譜に書き込む特殊な手はこの定数だけを使用する

### 棋譜に書き込む特殊な手

- 特殊な手を棋譜に書き込むのは、対局の記録だけである。終局した時点で、終局の理由に対応する特殊な手を手順の末尾に追加する（`src/features/game-record/lib/recordBook.ts` の `appendRecordEnding`）。終局の理由と特殊な手の対応は `docs/spec/features/game-play.md` に記載している
- 対応する定数がない終局（エンジンの異常、手詰まり、連続王手の千日手、トライ）では、特殊な手を追加しないで、最後の手のコメントに結果の行を追加する

### 局面検索の索引

- 索引は特殊な手を、局面が変わらないノードとして含める。局面は直前の手の後の局面と同じである
- 索引は、種類が定義されていなくて名前だけを保持する特殊な手（`SpecialMove::Any`。例: 封じ手）、不戦勝、不戦敗、トライがある手順を、その手の直前で終了する。その手で開始する変化を、変化の番号に数えない（`src-tauri/src/search/index/index_builder.rs` の `is_hidden_from_the_viewer`）。画面の変化の番号と一致させるためである。索引が除外する種類と、画面が表示する種類の一覧が一致しない棋譜があることは、`docs/spec/screens/position-search.md` の「実装していない動作」に記載している

## 実装していない動作

- 利用者が棋譜に特殊な手を追加する操作がない。`special` を棋譜に追加するコードは対局の記録の `appendRecordEnding` だけである

## 今後の要件

- 棋譜の末尾に、特殊な手を追加する操作を追加する。対象の種類は、次の11種類を含む（中断、投了、引き分け、持将棋、千日手、詰み、不詰、時間切れ、反則勝ち、反則負け、入玉勝ち）。棋譜の指し手の一覧の末尾に、特殊な手を追加するメニューを追加する
- 追加した特殊な手が、KIF、CSA、JKF の各形式への出力で失われないようにする
- 操作を追加する前に、棋譜の変換の結果を検査するテストを作成する。この要件の作業の中心は、画面ではなく棋譜の変換である。同じ `special` の値が、KIF、KI2、CSA、JKF で別の表記になり、形式によっては表現できない値があるためである。書き込みの変換は Tauri コマンド `write_kifu_to_file`（`write_kifu_file_internal`）が、読み取りの変換はフロントエンドの `src/entities/kifu/api/parse.ts` が実行する。2つの Tauri コマンド（`normalize_jkf`、`convert_jkf_to_format`）は登録しているが、フロントエンドは呼び出していない
  - 特殊な手の変換を検査するテストは2種類である
  - 1種類目は、対局の終局で書き込む7種類（`TORYO`、`TIME_UP`、`TSUMI`、`SENNICHITE`、`JISHOGI`、`KACHI`、`CHUDAN`）を、保存の処理（`write_kifu_file_internal`）で kif、csa、jkf に書き込んで、読み取った結果を比較する（`src-tauri/src/kifu/convert.rs` の `every_special_move_a_game_ends_with_survives_a_round_trip`）
  - 2種類目は、フィクスチャ（`src-tauri/tests/fixtures/kifu_save_round_trip.json`）の棋譜を書き込んだ本文と、その本文を読み取った JKF を、フィクスチャと比較する（同じファイルの `added_samples_match_the_shared_round_trip` と、`src/entities/kifu/api/__tests__/kifuSaveRoundTrip.check.test.ts`）。フィクスチャには、9種類の特殊な手（`SENNICHITE`、`JISHOGI`、`TIME_UP`、`-ILLEGAL_ACTION`、`ILLEGAL_MOVE`、`KACHI`、`TSUMI`、`CHUDAN`、`TORYO`）がある KIF の棋譜と、`CHUDAN` がある KI2 の棋譜がある
  - テストしていないのは、`FUZUMI`、KI2 への出力（`CHUDAN` を除く）、`ILLEGAL_MOVE` と `-ILLEGAL_ACTION` の CSA と JKF への出力、`normalize_jkf` と `convert_jkf_to_format` の、特殊な手がある棋譜の処理である

## 決定していない事柄

- 要件の種類のうち、反則勝ち、反則負け、引き分けは、`JKFSpecial` の定数にない。対局の終局のうち、トライ、手詰まり、連続王手の千日手にも、対応する定数がない。定数を追加するか、別の表現にするかは、決定していない
- 判断した時点の確認では、棋譜の読み取りで `special` にならない終局の理由があった（例: CSA の `%TIME_UP`）。変換はリポジトリの外のクレート（oxshogi）が実行する。この文書の作成では確認していない
- 棋譜の変換のテストを作成する時期は `docs/OPEN-QUESTIONS.md` の「棋譜の変換を検査するテストの時期」に記載している
