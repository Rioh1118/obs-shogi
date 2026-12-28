# 決定表: 局面の文字列から定跡のキーへの変換の失敗

対象は `src-tauri/src/book/sfen/key.rs` の `book_key_or_reason` である。この関数は状態を保持しない。局面の文字列（SFEN、または `startpos`）から、定跡のキー（`BookKey`）、または失敗の理由の文を返す。公開している関数は `to_book_key` と `to_book_key_in_file` の2つで、どちらも `book_key_or_reason` を呼び出して、失敗の種類と、利用者が次に実行する操作の文を追加する。`to_book_key` は、定跡を検索する Tauri コマンド（`src-tauri/src/book/commands.rs` の `resolve_lookup`）から呼び出して、失敗の種類を `InvalidSfen` にする。`to_book_key_in_file` は、定跡のファイルの読み取り（`src-tauri/src/book/yaneuraou_db/expand.rs`）から呼び出して、失敗の種類を `InvalidContent` にする。

確認する動作: 正しい局面の文字列を、長さの検査が拒否しないか。先に判定する検査が、後の検査に該当する入力を処理して、後の検査の失敗の文が返らない組み合わせを、テストが検査しているか。

## 要約

- 規則は14個である。「テストなし」の規則は1個である（G12）
- G0 は、他の全部の検査より先に判定する。256字を超える入力のテストは、1つのトークンが長い入力と、正しい局面の後に長いトークンがある入力の2つである。トークンが不足している入力、値が不正な入力、トークンが多い入力、駒の数が多い入力で、256字を超える入力のテストはない。G0 は、トークンを読み取る前に判定するので、結果は入力の形によって変わらない
- 次に実施する作業は、作成するテストが1件である

## 条件

| ID  | 条件                           | 判定する箇所                |
| --- | ------------------------------ | --------------------------- |
| C1  | 入力の長さ                     | `measured_len`              |
| C2  | 前置き（`position`、`sfen`）   | `book_key_or_reason`        |
| C3  | トークンの数                   | `book_key_or_reason`        |
| C4  | 手番と、手数の表記             | `book_key_or_reason`        |
| C5  | 盤面の表記                     | `normalize_board`           |
| C6  | 持駒の表記                     | `normalize_hands`           |
| C7  | 駒の数                         | `PieceCounts` の `validate` |
| C8  | oxshogi が文字列を読み取れるか | `oxshogi_key`               |

- C1 の長さは、空白で区切ったトークンごとに、文字数に1を加えた値の合計である。空白の数は、長さに影響しない（`extra_whitespace_does_not_make_a_position_too_long`）
- C2 では、先頭の `position` と、その次の `sfen` を無視する

## 規則

`book_key_or_reason` は、次の順序で判定して、最初に該当した規則の理由の文を返す。テストは、全部 `src-tauri/src/book/sfen/key.rs` にある。

- G0: 長さが256（`MAX_INPUT_CHARS`）を超える場合は、「局面として長すぎる」を返す
  - テスト: `a_position_that_is_too_long_is_rejected_before_building_the_reason`
- G1: `startpos` の次にトークンがある場合は、G6 または G8 と同じ理由の文を返す。トークンがない場合は、平手の開始局面のキーを返す
  - テスト: `rejects_a_position_with_moves`、`rejects_trailing_tokens_after_the_position`、`expands_startpos`
- G2: 盤面のトークンがない場合は、「局面が空」を返す
  - テスト: `rejects_input_that_is_not_a_position`
- G3: 手番のトークンがない場合は、「手番が無い」を返す
  - テスト: `rejects_input_that_is_not_a_position`
- G4: 持駒のトークンがない場合は、「持駒が無い」を返す
  - テスト: `rejects_input_that_is_not_a_position`
- G5: 手番が `b` でも `w` でもない場合は、「手番が b でも w でもない」を返す
  - テスト: `rejects_input_that_is_not_a_position`
- G6: 手数の位置のトークンが `moves` の場合は、「局面の後ろに指し手列が付いている」を返す
  - テスト: `rejects_a_position_with_moves`
- G7a: 手数が、10進の数字だけではない場合と、`0` の他で先頭が `0` の場合は、「手数の綴りが数値でない」と、手数のトークンを返す。`+` を付けた手数も該当する
  - テスト: `rejects_a_non_numeric_move_number`、`rejects_spellings_that_would_unbound_the_length`
- G7b: 手数が `u32` の範囲を超える場合は、「手数が大きすぎる」と、手数のトークンを返す
  - テスト: `a_long_token_is_truncated_in_the_reason`
- G8: 手数の後にトークンがある場合は、「局面の後ろに余分なトークン」と、そのトークンを返す。そのトークンが `moves` の場合は、G6 と同じ理由の文を返す
  - テスト: `rejects_trailing_tokens_after_the_position`、`rejects_a_position_with_moves`
- G9: 盤面を読み取れない場合は、`normalize_board` の理由の文を返す
  - テスト: `rejects_a_broken_board`、`gold_and_king_cannot_be_promoted`
- G10: 持駒を読み取れない場合は、`normalize_hands` の理由の文を返す
  - テスト: `rejects_a_broken_hand_field`、`a_king_cannot_be_in_hand`、`rejects_spellings_that_would_unbound_the_length`
- G11: 駒の数が、1組の駒の数を超える場合と、同じ側に玉が2枚以上ある場合は、`PieceCounts` の `validate` の理由の文を返す
  - テスト: `rejects_more_pieces_than_the_set_holds`
- G12: G0 から G11 に該当しないで、oxshogi が文字列を `BookKey` に変換できない場合は、「局面として読めない」を返す。テストなし

どの規則にも該当しない場合は、手数を除いた局面のキーを返す（`drops_the_move_number`、`same_position_with_different_move_number_maps_to_one_key`、`accepts_a_missing_move_number`、`strips_the_usi_prefixes`）。

## 不変条件

1. 正しい局面の文字列は、G0 に該当しない。正しい局面の文字列の長さの最大は194である（テストの `LONGEST_VALID_INPUT_CHARS`）。盤に玉が2枚だけあり、駒がない升を1升ずつ `1` で記載して、残りの38枚の駒を、1枚ずつ数を付けて持駒に記載して、前置きと10桁の手数を付けた場合である。`MAX_INPUT_CHARS` を194より小さくすると、コンパイル時の `assert!` が失敗する。最大の入力を受け付けることは `a_maximally_spelled_board_is_accepted` が検査する。この計算は、G7a と G10 が、先頭が `0` の数と `+` を付けた数を拒否することに依存する。受け付けると、正しい局面の長さの上限がなくなる
2. 失敗の `message` の長さは、入力の長さに比例しない。理由の文と、入力の引用は、決まった長さで打ち切る（`truncate_for_message`、`excerpt`）。`message` はログに出力する。ログのファイルの上限は200,000バイト（`LOG_FILE_BUDGET`）で、上限を超えると、それまでのファイルを削除して、新しいファイルに出力する設定である（`RotationStrategy::KeepOne`）。1件の失敗の `message` が長いと、それまでのログが早く失われる。検査するテストは `a_long_token_is_truncated_in_the_reason` である
3. 不正な入力に、キーを返さない。不正な入力にキーを返すと、定跡の検索は0件を返して、定跡にない局面と区別できなくなる。G9、G10、G11 のテストが検査する

## 設計の判断

- 局面の文字列を読み取る実装は `book_key_or_reason` だけにする。検査を追加する場所は、`book_key_or_reason`、`normalize_board`、`normalize_hands`、`PieceCounts` の `validate` のどれかである。公開している2つの関数に検査を追加すると、一方の呼び出しだけで検査が増えて、この表の規則と一致しなくなる
- 状態を保持しない関数に、表を作成する。先に判定する検査が、後の検査に該当する入力を処理する関係は、検査を1件ずつ確認しても発見できないためである
- 失敗の文に、長さの上限がない入力の一部が入る分岐は5つである（G7a、G7b、G8 と、G10 の、数の先頭が `0` の分岐と、数が範囲にない分岐）。他に、入力の1文字または2桁以下の数が入る分岐が4つあるが、長さが決まっているので、文字列を短くする処理は必要がない。この5つを検査するテスト（`a_long_token_is_truncated_in_the_reason`）は、入力の全体を256字以下にして、1つのトークンだけを150字にしている。入力の全体を長くすると G0 に該当して、5つの分岐に到達しない。同じ目的のテストを作成する場合は、全体の長さと、1つのトークンの長さを分ける
- 不変条件1のテストと、コンパイル時の `assert!` は、同じ関数（`measured_len`）で長さを数える。一方を、空白を含む文字数で数えると、境界の値で、2つの結果が一致しなくなる

## 次に実施する作業

### テストを作成する

- G12: `src-tauri/src/book/sfen/key.rs` に、「g12_a_position_that_oxshogi_cannot_read_is_reported_as_unreadable」を作成する。G0 から G11 に該当しないで、oxshogi が読み取れない文字列があるかどうかを、先に確認する。ない場合は、この分岐に到達しないので、テストを作成しないで、この規則に、到達しない理由を記載する
