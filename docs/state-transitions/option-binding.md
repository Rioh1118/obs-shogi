# 決定表: エンジンに送るオプションの値

対象は `src-tauri/src/engine/binding.rs` の `bind` と `book_load_warning` である。`bind` は状態を保持しない。エンジンが返したオプションの定義と、入力（`BindingInput`）から、送る値と警告（`Bound`）を決定する。呼び出すのは、検討と詰み探索の起動（`src-tauri/src/engine/analysis/start.rs` の `bind_for`）と、対局の起動（`src-tauri/src/engine/game/start.rs`）である。警告の文と、警告を表示する場所は、`docs/spec/features/book.md` の「エンジンに定跡を送る規則」と、`docs/spec/features/engine-standardization.md` の「オプションの値を送る規則」に記載している。

確認する動作: エンジンが返したオプションの定義と、利用者の選択が、どの組み合わせの場合も、利用者が選択していない評価関数または定跡でエンジンが動作する値を送らないか。エンジンが終了する値を送らないか。

## 要約

- 規則は21個である。「テストなし」の規則は1個である（R6）
- 該当する定義を返す実際のエンジンで検査していない規則は4個である（E1、E4、B2、B3）。テストは、1行だけの定義を使用している。R2、R3、R4 のように、エンジンごとの定義の違いが結果に影響しない規則は、この数に含めない
- 次に実施する作業は、作成するテストが2件、画面で動作確認する事項が1件である

## 条件

| ID  | 条件                                     | 判定する箇所              |
| --- | ---------------------------------------- | ------------------------- |
| C1  | 評価関数を受け取るオプションの名前       | `eval_option`             |
| C2  | 選択した評価関数（ファイル、フォルダ）   | `BindingInput` の `eval`  |
| C3  | 定跡のファイルを受け取るオプションの型   | `book_file_option`        |
| C4  | `BookDir` の定義の有無                   | `declares_book_dir`       |
| C5  | 選択した定跡と、検討で使用するかどうか   | `BindingInput` の `book`  |
| C6  | エンジンが定跡のパスを受け付けるかどうか | `book_path_support`       |
| C7  | 利用者の値と、オプションの型             | `user_value`              |
| C8  | 呼び出す側が指定する固定の値             | `BindingInput` の `fixed` |

- 判定に使用する入力は3つだけである。その起動でエンジンが返したオプションの定義（`usi` への応答の `option` の行）。画面が渡す、評価関数のパス、定跡のパス、利用者の値。呼び出す側が指定する固定の値。実行ファイルの名前は使用しない
- C2 のファイルとフォルダの区別は、プロセスを起動する前に、ディスクで確認する。確認の上限は2秒である（`EVAL_STAT_TIMEOUT`）。起動が取り消された場合は、確認を中断する。確認できない場合は、ファイルとして処理する
- C6 は、B1 でファイルの名前が選択肢にない場合だけ、起動したプロセスで確認する（`src-tauri/src/engine/setup.rs` の `check_book_path_support`）。確認の上限は5秒である（`BOOK_PATH_CHECK_LIMIT`）。確認の方法は `docs/spec/features/book.md` の「エンジンに定跡を送る規則」に記載している
- 検討と対局は、プロセスを起動する前に、入力の値を検査する（`src-tauri/src/engine/start_input.rs` の `validate_input`）。値の数が128個を超える場合、名前または値が8,192バイトを超える場合、名前または値に改行（LF、CR）または NUL がある場合は、プロセスを起動しないで、起動を失敗にする。評価関数のパスと定跡のパスも、検査の対象である。失敗の種類は `invalidValue` である（`docs/spec/features/engine-standardization.md` の「起動」）
  - テスト: `options_that_cannot_be_sent_are_refused_before_starting`
- C8 の値は、検討と詰み探索では、`ConsiderationMode` の `true` と `USI_Ponder` の `false` である（`analysis_fixed_values`）。対局では、`MultiPV` の `1` と、`USI_Ponder` の対局者の設定の値である（`game_fixed_values`）

## 規則

テストは、指定がない場合は `src-tauri/src/engine/binding.rs` にある。

### 評価関数

評価関数を受け取るオプションは、E1 から E4 の順序で判定して、最初に該当した1つを使用する。

- E1: 定義に `DNN_Model`、または `DNN_Model` の後に数字だけが続く名前がある場合は、その名前に、選択したファイルのパスを送る
  - テスト: `a_dnn_model_wins_over_eval_file`
- E2: 定義に `EvalFile` がある場合は、`EvalFile` に、選択したファイルのパスを送る
  - テスト: `zermelo_takes_the_eval_file`
- E3: 定義に `EvalDir` がある場合は、`EvalDir` に、フォルダのパスを送る。ファイルを選択している場合は親のフォルダを、フォルダを選択している場合はそのフォルダを送る
  - テスト: `yaneuraou_takes_the_eval_folder`
- E4: 定義に `Eval_Dir` がある場合は、E3 と同じ値を `Eval_Dir` に送る
  - テスト: `eval_dir_with_an_underscore_takes_the_folder`
- E5: E1 から E4 の名前が定義になく、評価関数を選択している場合は、送らないで、警告 `evalNotSupported` を返す
  - テスト: `an_eval_that_cannot_be_sent_is_a_warning`
- E6: 評価関数を選択していない場合は、送らない。E1 から E4 の名前が定義にある場合は、警告 `evalNotChosen` を返す。エンジンは、エンジンの既定の場所から評価関数を読み込む
  - テスト: `an_eval_not_chosen_is_a_warning_when_the_engine_takes_one`
- E7: E1 または E2 に該当して、フォルダを選択している場合は、送らないで、警告 `evalNeedsFile` を返す
  - テスト: `an_eval_that_cannot_be_sent_is_a_warning`

### 定跡

定跡のファイルを受け取るオプションは、`BookFile`、`Book_File` の順序で、定義にある最初の1つを使用する。定跡を選択していない場合と、検討で使用しない場合は、B6 を適用する。

- B1: 定義に `BookDir` があり、定跡のファイルを受け取るオプションの型が `combo` の場合は、選択したファイルの名前を、選択肢から検索する。大文字と小文字が一致する選択肢を先に検索して、ない場合は、大文字と小文字を区別しないで検索する。`.ybb` のファイルは、拡張子を `.db` に置き換えた名前で検索する
  - 選択肢にある場合は、`BookDir` に親のフォルダを、定跡のファイルを受け取るオプションに選択肢の文字列を送る
    - テスト: `a_book_name_in_the_vars_goes_by_name`、`an_exact_book_name_wins_over_a_case_insensitive_one`、`a_ybb_book_goes_by_its_db_name_and_is_confirmed_by_its_own_path`
  - 選択肢になく、`.ybb` のファイルの場合は、送らないで、警告 `bookNameNotInVars` を返す。C6 を確認しない
    - テスト: `the_path_check_is_asked_only_for_a_name_outside_the_vars`
  - 選択肢になく、エンジンがパスを受け付ける場合は、`BookDir` に親のフォルダを、定跡のファイルを受け取るオプションにパスを送る
    - テスト: `a_name_outside_the_vars_goes_as_a_path_when_the_engine_accepts_paths`
  - 選択肢になく、C6 の確認に上限の時間まで応答がなかった場合は、送らないで、警告 `bookPathCheckTimedOut` を返す
    - テスト: `no_answer_to_the_path_check_switches_the_book_off_with_its_own_warning`
  - 選択肢になく、その他の場合は、送らないで、警告 `bookNameNotInVars` を返す
    - テスト: `a_book_name_outside_the_vars_is_not_sent_and_the_book_is_switched_off`
- B2: 定跡のファイルを受け取るオプションの型が `string` または `filename` の場合は、そのオプションに、選択したファイルのパスを送る
  - テスト: `a_book_path_goes_to_a_path_option_or_is_switched_off`
- B3: B1 と B2 に該当しない場合（定跡のファイルを受け取るオプションがない場合と、型が `combo` で `BookDir` がない場合）は、送らないで、警告 `bookNotSupported` を返す
  - テスト: `a_book_path_goes_to_a_path_option_or_is_switched_off`。定跡のファイルを受け取るオプションがない場合だけを検査する
- B4: B1 または B2 で定跡を送った場合は、`USI_OwnBook`、`OwnBook` の順序で、定義にある最初の1つに `true` を送る
  - テスト: `of_two_names_for_the_same_role_the_first_one_is_used`
- B5: B1 または B2 で定跡を送った場合で、定義に `IgnoreBookPly` があり、利用者が値を指定していないときは、`IgnoreBookPly` に `true` を送る。利用者が値を指定している場合は、R3 と R4 に従って、利用者の値を送る
  - テスト: `a_sent_book_is_looked_up_without_its_ply`、`the_users_ignore_book_ply_wins`、`ignore_book_ply_is_sent_only_with_a_book`、`the_value_shown_for_a_book_is_the_value_sent`
- B6: 定跡を送らない場合（選択していない場合、検討で使用しない場合、B1 で送らなかった場合、B3）は、定跡を使用しない設定を送る。B4 のオプションが定義にある場合は、`false` を送る。定跡のファイルを受け取るオプションの型が `combo` で、選択肢に `no_book` がある場合は、`no_book` を送る。定跡のファイルを受け取るオプションが定義にあり、どちらも送れない場合は、警告 `bookCannotBeDisabled` を返す
  - テスト: `a_book_not_used_in_analysis_is_switched_off`、`switching_off_uses_the_declared_name_or_warns`、`a_book_name_outside_the_vars_is_not_sent_and_the_book_is_switched_off`

### 定跡を読み込めたかどうかの確認

`book_load_warning` は、`readyok` までにエンジンが返した行から、警告を決定する。確認するのは、定跡をパスで送った場合（B1 のパス、B2）と、`.ybb` のファイルを名前で送った場合である。`.db` のファイルを名前で送った場合は、確認しない。

- L1: 送ったパス、または拡張子を `.db` に置き換えたパスと、`can't read file` を含む行がある場合は、警告 `bookNotLoaded` を返す
  - テスト: `a_sent_book_path_is_checked_against_what_the_engine_said`
- L2: L1 に該当しないで、B1 でパスを送った場合、または `.ybb` のファイルを名前で送った場合に、そのパスと `read book file` を含む行がないときは、警告 `bookLoadUnconfirmed` を返す。B2 では、この確認を実行しない
  - テスト: `a_sent_book_path_is_checked_against_what_the_engine_said`、`a_ybb_book_goes_by_its_db_name_and_is_confirmed_by_its_own_path`、`a_db_book_sent_by_name_is_not_confirmed`

### 利用者の値と、送る順序

- R1: 評価関数を受け取るオプション（E1 から E4 で該当した1つ）、`BookFile`、`Book_File`、`BookDir`、`USI_OwnBook`、`OwnBook`、固定の値と同じ名前のオプションには、利用者の値を送らないで、警告 `overriddenByBinding` を返す（`reserved_names`）。評価関数と定跡を送らなかった場合も、送らない
  - テスト: `bindings_win_over_user_values`、`reserved_names_are_what_the_fields_own`、`an_eval_value_is_not_sent_even_without_an_eval`
- R2: 定義にない名前の利用者の値は、送らないで、警告 `notDeclared` を返す
  - テスト: `user_values_are_fitted_to_the_declaration`
- R3: 型と一致しない値は、送らないで、警告 `invalidType` を返す。`check` では、大文字と小文字を区別しないで `true` と `false` を受け付けて、小文字で送る。`spin` では、整数として読み取れない値が該当する
  - テスト: `a_value_of_the_wrong_type_is_not_sent`、`user_values_follow_the_shared_fit_table`
- R4: `spin` の範囲にない値は、範囲の端の値に変更して送り、警告 `clamped` を返す。`combo` の選択肢にない値は、送らないで、警告 `notInVars` を返す。`button` は送らない。警告も返さない
  - テスト: `user_values_are_fitted_to_the_declaration`、`a_button_is_never_sent`、`user_values_follow_the_shared_fit_table`
- R5: 送る順序は、利用者の値（定義の順序）、評価関数の値、定跡の値、固定の値である。固定の値は、定義に名前がある場合だけ送る
  - テスト: `the_order_is_declaration_then_bindings_then_fixed`、`fixed_values_are_sent_only_when_declared`
- R6: オプションの名前は、大文字と小文字を区別して、完全に一致する場合だけ、同じ名前として処理する。例外は、B1 の、ファイルの名前と選択肢の比較である。テストなし
- USI の行で送れない名前（語 `value` を含む名前など）の値は、送らないでログに出力する。起動を失敗にすると、その名前のオプションを定義しているエンジンを使用できなくなるためである
- 準備済みのエンジンに値を送り直した場合も、`isready` を送る。やねうら王は、`isready` を受信した時点で評価関数と定跡を読み込むためである

## 不変条件

1. 警告は、起動を失敗にしない。送らなかった値と、変更して送った値を、呼び出す側に返す
2. 定跡を送れなかった場合は、定跡を使用しない設定を送る（B6）。B4 のオプションに `true` だけを送ると、エンジンが、エンジンの既定の定跡を使用して、利用者が選択していない定跡で動作するためである。エンジンの動作は、この文書の作成では確認していない
3. 1つのオプションを2回送らない（`bindings_win_over_user_values`）
4. USI のオプションの名前は、Rust だけが決定する。フロントエンドは名前を組み立てない（`src/__tests__/usiNamesStayInRust.test.ts`）

## 設計の判断

- 実行ファイルの名前を、判定に使用しない。名前が同じ別のエンジンと、名前を変更したエンジンで、判定を誤るためである
- やねうら王のバージョンを、オプションの定義から推測しない。V8.30 と V9.00 は、定跡の定義（`BookDir` と、`BookFile` の選択肢）が同じである（`v830_and_v900_declare_the_book_the_same_way`）。他の名前の有無でバージョンを推測すると、次のバージョンで判定を誤る
- R6 で大文字と小文字を区別する理由は、大文字と小文字を区別するエンジンがあるためである。判断した時点の調査の結果で、対象のエンジンの記録はない
- R3 で、型と一致しない値を送らない理由は、送るとエンジンが終了するためである。判断した時点の調査の結果で、この文書の作成では確認していない
- E3 と E4 でファイルを選択した場合は、ファイルの名前を送らない。エンジンは、エンジンが決定した名前のファイルを読み込む（`docs/spec/features/eval-files.md` の「評価関数の型」）
- Windows では、ASCII の他の文字を含む評価関数のパスを、8.3 形式の短い名前で送る（`src-tauri/src/engine/ascii_path.rs` の `prefer_ascii`）。判断した時点の調査では、やねうら王の V9.00 から v9.40 は、受け取ったパスを ANSI コードページで開くので、UTF-8 の日本語のパスを読み込めなかった。最後の名前（ファイルの名前、または選択したフォルダの名前）が ASCII の場合は、最後の名前を変更しないで、フォルダの部分だけを短い名前にする。短い名前は、拡張子を3文字にするためである。ディスクを確認できない場合と、短い名前を取得できない場合は、元のパスを送る。定跡のパスは、元のパスのまま送る
- B5 で `IgnoreBookPly` に `true` を送る理由は、`docs/spec/features/book.md` の「設計の判断」に記載している
- 対局の起動は、警告を画面に返さないで、ログにだけ出力する
- C6 の確認と、定跡を読み込めたかどうかの確認は、テスト用のエンジンで検査する（`src-tauri/src/engine/analysis/analyzer.rs` の `a_book_outside_the_vars_is_sent_as_a_path_only_when_it_is_accepted_and_read` と `an_engine_that_dies_during_the_path_check_fails_with_its_output`）。エンジンがパスを受け付けない場合の行、定跡を読み込んだ場合の行、読み込めなかった場合の行は、やねうら王が返した行（`src-tauri/tests/fixtures/usi/yaneuraou-book-lines.txt`）で検査する。受け付けない場合の行を検査するテストは `src-tauri/src/engine/setup.rs` の `the_real_v900_rejection_line_is_read_as_a_rejection` である。値がエンジンのオプションまで届くことは、`EvalFile` を返すテスト用のエンジンで検査する（`the_eval_goes_by_the_declared_name_and_cwd_is_the_engine_folder`）
- C6 の確認の結果は保存しない。同じパスのエンジンを別のバージョンに置き換えた場合に、保存した結果が、起動したエンジンの動作と一致しなくなるためである
- プロセスを起動する前の検査で長さを制限する理由は、長い値の書き込みが `WRITE_TIMEOUT` を超えると、エンジンが標準入力を読み取らない場合と同じ失敗になり、値が長いことが分からないためである。SFEN は、最長の駒落ちでも100バイト未満である
- エンジンの作業フォルダは、実行ファイルのフォルダにする。オプションの値の相対パスを、作業フォルダから解決するエンジンがあり、他のフォルダにすると、同じ設定の値が別のファイルを指すためである。判断した時点の調査の結果で、対象のエンジンの記録はない

## 次に実施する作業

### テストを作成する

- R6: `src-tauri/src/engine/binding.rs` に、「r6_a_name_that_differs_only_in_case_is_not_declared」を作成する。定義の名前と、大文字と小文字だけが異なる名前の利用者の値を渡して、警告 `notDeclared` を返すことを検査する

- B3: 同じファイルに、「b3_a_combo_without_book_dir_switches_the_book_off」を作成する。定跡のファイルを受け取るオプションの型が `combo` で、`BookDir` がない定義を渡して、警告 `bookNotSupported` を返すことを検査する

### 画面で動作確認する

- E1、E4、B2、B3: 該当する定義を返す実際のエンジンで、評価関数と定跡を選択して、検討を開始する。期待する結果は、エンジンが、選択したファイルを読み込むことである。テストが使用している、実際のエンジンが返した定義は、やねうら王の V8.30、やねうら王の V9.00、zermelo の3つだけである（`src-tauri/tests/fixtures/usi/`）。この3つの定義は、E2、E3、B1、B6 に該当する
