# 状態遷移表: エンジンのプロセスの待機と貸し出し

対象は `src-tauri/src/engine/engines.rs` の `Engines` である。`Engines` は、エンジンの準備と、使用していないプロセスの待機を処理する。待機しているプロセスは `waiting` が保持する。準備を依頼するのは、検討（`src-tauri/src/engine/analysis.rs`）、詰み探索（`src-tauri/src/engine/mate.rs`）、対局（`src-tauri/src/engine/game/session.rs`）の3つである。「貸し出し」は、待機しているプロセスを、準備を依頼した機能に渡すことである。この表は1つのプロセスの状態を記載する。渡した後の探索の状態は、検討は `docs/state-transitions/analysis.md` に、対局は `docs/state-transitions/game-session.md` に、詰み探索は `docs/state-transitions/mate-search.md` に記載している。

確認する動作: 使用していないエンジンのプロセスを、設定が一致する次の用途に渡す場合に、1つのプロセスを2つの用途が同時に使用しないか。使用されないプロセスが残り続けないか。

## 要約

- 組み合わせは72個である。「テストなし」の組み合わせは2個である（K3×P4、K3×P8）。どちらも、取り消された設定の再送が失敗した場合の動作である。再送が失敗したプロセスを終了させないで残す不具合を、テストが検出しない
- 一部の分岐にテストがない組み合わせは2個である（K1×P2 の、複数のプロセスが条件を満たす場合の順序。K2×P4 の、プロセスの終了ではない原因で失敗した場合）
- 「仕様なし」の組み合わせはない
- 次に実施する作業は、作成するテストが4件である

## 状態

| ID  | 名前                           | 条件式                                    | 値を設定する箇所                  |
| --- | ------------------------------ | ----------------------------------------- | --------------------------------- |
| K0  | 使用されている                 | 使用する側が `ReadyEngine` を所有している | `ready` の成功、`take_back`       |
| K1  | 待機している                   | `waiting` にあり、`analysis` が `None`    | `put_idle`                        |
| K2  | 設定を再送している             | 使用する側が `refit` を待っている         | `refit`                           |
| K3  | 取り消された再送が継続している | `refit` が取り消しで返った後である        | `refit` の取り消し                |
| K4  | 終了している                   | `Processes` の記録にない                  | `ReadyEngine` の `end` とドロップ |
| K5  | 検討の次の探索まで待機している | `waiting` にあり、`analysis` が `Some`    | `put_for_analysis`                |

- `ReadyEngine` は、プロセスの所有者である。複製できないので、1つのプロセスを所有する値は1つだけである。ドロップすると、プロセスを強制終了する
- K0 のプロセスを所有する変数は、検討と詰み探索では探索のタスク、対局では対局者ごとの `Seat` の `engine` である。対局の探索の間は、探索のタスクが所有する
- K3 では、`refit` が開始したタスクが、`readyok` と、`usinewgame` の書き込みを待っている。使用する側は、プロセスを所有していない
- 詰み探索は、探索が完了したプロセスを、60秒（`mate.rs` の `IDLE_LIMIT`）の間は待機させないで保持する（`State` の `kept`）。この間のプロセスは K0 である
- 検討は、探索していないプロセスを K5 で待機させる。K5 のプロセスは、検討の状態では「起動済み」である（`docs/state-transitions/engine.md` の P2）

## イベント

| ID  | 名前                                 | 発生元                               |
| --- | ------------------------------------ | ------------------------------------ |
| P1  | 待機させる                           | 使用する側（`put_idle`）             |
| P2  | 準備を依頼する                       | 使用する側（`ready`）                |
| P3  | 設定の再送の成功                     | `refit` のタスク                     |
| P4  | 設定の再送の失敗                     | `refit` のタスク                     |
| P5  | 使用する側の取り消し                 | `ready` に渡した `CancellationToken` |
| P6  | 待機の時間の上限の経過               | `put_idle` が開始したタスク          |
| P7  | 待機の数の上限の超過                 | 別のプロセスの `put_idle`            |
| P8  | プロセスの終了                       | エンジン                             |
| P9  | 対局の、もう一方の対局者の起動の失敗 | `Games` の `start`                   |
| P10 | 対局が、検討のプロセスを使用する     | 対局（`ready`）                      |
| P11 | 検討の次の探索まで待機させる         | 検討（`put_for_analysis`）           |
| P12 | 検討が取得する                       | 検討（`take_back`）                  |

- P1 が発生するのは、次の6つの場合である。検討または詰み探索が、保持しているプロセスを使用できない設定で準備を依頼した場合と、送れない値で準備を依頼した場合（`ready`）。検討の使用を終了した場合（`analysis.rs` の `end`）。検討の探索が完了した時点で、検討がそのプロセスの使用を終了していた場合（`analysis.rs` の `wait_for_next`）。詰み探索の準備が完了した時点で、開始が取り消されていた場合（`mate.rs` の `start_with`）。対局を閉じた場合（`session.rs` の `close`）。取り消された再送が成功した場合（`refit`）。検討は、`stop` に `bestmove` を返していないプロセスを、待機させないで強制終了する。対局は、探索の停止を10秒以内（`CLOSE_IDLE_TIMEOUT`）に確認できない場合に、待機させないで、全部のプロセスを終了させる
- P2 では、使用する側が保持しているプロセス、K1 のプロセスの順に検索する。対局の場合は、最後に K5 のプロセスを検索する（P10）。使用するプロセスは、次の3つを全部満たすプロセスである（`fits`）
  - 起動の方法（`Origin`）が同じである。`Origin` は、実行ファイルのパス、作業フォルダ、評価関数と定跡のパス、評価関数と定跡のファイルのサイズと更新時刻、送る評価関数のパス、定跡を検討で使用するかどうかを比較する
  - 送る値のうち、`options::values_needing_restart` が返す値が、送ってある値と同じである
  - 探索していないで、終了していない（`is_idle`）
- 複数の K1 のプロセスが条件を満たす場合は、後に待機させたプロセスを使用する。最後に使用した用途（`Purpose`）は、条件に含めない
- `options::values_needing_restart` が返す値は、次の3種類のオプションの値である。評価関数と定跡を指定するオプション。型が `string` または `filename` のオプション。既定値がないオプション（型が `button` のオプションを除く）
- P3 の再送は、次の3つのどれかに該当する場合に実行する（`refit`）。最後に使用した用途と異なる。前の用途が対局であった。送ってある値と、今回送る値が異なる。該当しない場合は、何も送らないで K0 に遷移する。再送する場合は、前に送って今回は送らないオプションを、エンジンが返したオプションの順序で、既定値で送る（`options::values_to_resend`）。次に今回の値を送り、`isready` と `usinewgame` を送る
- P4 は、書き込みの失敗、`readyok` の前のプロセスの終了、期限の超過である。期限を指定するのは対局だけである（1局の起動の上限の `START_TIMEOUT`）
- P5 が発生するのは、詰み探索と検討である。詰み探索では、次の開始と中止が、開始を取り消す。検討では、次の起動と、使用の終了が、起動を取り消す。対局は、取り消されない `CancellationToken` を渡す
- P10 が発生するのは、K5 のプロセスが P2 の3つの条件を満たして、条件を満たす K1 のプロセスがない場合である。`put_for_analysis` が返した `UsedByGame` の `wait` が真を返して、検討に伝わる
- P11 と P12 は、検討だけが使用する。P12 では、待機している間に終了したプロセスも取得できる
- 4種類のイベントを確認した結果は、次のとおりである。条件が成立しなくなるイベントは P8 である。値を変更しない再初期化は、再送しない場合の P2 である。処理の途中の利用者の操作は P5 である。処理の失敗は P4 と P9 である

## 遷移

テストは、指定がない場合は `src-tauri/src/engine/engines.rs` の `tests` にある。`search_turn.rs` は `src-tauri/src/engine/search_turn.rs`、`session.rs` は `src-tauri/src/engine/game/session.rs` である。全部のテストは、テスト用のエンジンのプロセスを起動する。

### K0（使用されている）

- P1: プロセスが探索中の場合と、終了している場合は、待機させないで終了させる（K4）。他の場合は、`waiting` に追加する（K1）
  - テスト: 待機させる分岐は、`a_waiting_engine_is_used_once_and_only_if_it_loaded_the_same_files`、`a_held_engine_is_used_first_and_waits_if_it_does_not_fit`、`mate.rs` の `the_kept_engine_is_set_again_or_waits_for_other_settings`、`session.rs` の `the_next_game_uses_the_engine_of_the_closed_game` が検査する。探索中のプロセスを終了させる分岐は、`an_engine_that_ended_or_still_searches_is_not_kept` が検査する
- P2: 使用する側が保持しているプロセスを `ready` に渡した場合だけ発生する。条件を満たす場合は、そのプロセスを使用する。再送する場合は K2 に遷移して、再送しない場合は K0 のままである。条件を満たさない場合は、P1 の処理を実行する
  - テスト: `a_held_engine_is_used_first_and_waits_if_it_does_not_fit`、`mate.rs` の `the_kept_engine_is_set_again_or_waits_for_other_settings`
- P3、P4、P5、P6、P7: 発生しない。使用されているプロセスは、`waiting` になく、待機の数に含めない
- P8: `Engines` は処理しない。使用する側が、プロセスの終了を処理する。対局が使用した検討のプロセスが終了した場合は、検討のエンジンの終了として通知しない
  - テスト: `search_turn.rs` の `an_engine_that_a_game_uses_is_replaced`
- P9: 起動できた対局者のプロセスを、待機していたプロセスを使用した場合も、待機させないで終了させる（K4）
  - テスト: `session.rs` の `a_failed_start_leaves_no_engine`
- P10: 検討が探索しているプロセスは、`waiting` にないので、対局は使用しない。K0 のままである。対局は新しいプロセスを起動する
  - テスト: `search_turn.rs` の `an_analyzing_engine_is_not_used_by_a_game_until_it_stops`
- P11: `waiting` に追加する（K5）。検討の起動の完了と、探索の完了で発生する。終了しているプロセスも追加する
  - テスト: `only_a_game_uses_the_engine_that_waits_for_the_analysis`、`search_turn.rs` の `an_analyzing_engine_is_not_used_by_a_game_until_it_stops`（探索の完了の後）、`an_engine_that_ends_is_reported_once_for_each_request_that_used_it`（終了しているプロセス）
- P12: 発生しない。使用されているプロセスは、`waiting` にない

### K1（待機している）

- P1: 発生しない
- P2: 条件を満たす場合は、`waiting` から削除して、使用する側に渡す。再送する場合は K2 に、再送しない場合は K0 に遷移する。条件を満たさない場合は、待機を継続する
  - テスト: `a_waiting_engine_is_used_once_and_only_if_it_loaded_the_same_files`、`a_used_engine_is_set_as_if_it_had_just_started`。複数のプロセスが条件を満たす場合の順序のテストはない
- P3、P4、P5: 発生しない
- P6: `waiting` から削除して、プロセスを終了させる（K4）。上限は60秒である（`engines.rs` の `IDLE_LIMIT`）
  - テスト: `waiting_is_limited_in_number_and_time`、`the_application_keeps_its_limits`（上限の値）
- P7: 先に待機させたプロセスから、`waiting` から削除して、終了させる（K4）。上限は2つである（`MAX_IDLE`）。K5 のプロセスと、終了したプロセスは、数に含めない
  - テスト: `waiting_is_limited_in_number_and_time`
- P8: 待機しているプロセスの終了を監視しない。終了したプロセスは、P2 で使用しない。次の P1 または P6 が、`waiting` から削除する（K4）
  - テスト: `an_engine_that_ended_or_still_searches_is_not_kept`（P2 で使用しないことを検査する。`waiting` から削除することは検査していない）
- P9、P10、P11、P12: 発生しない

### K2（設定を再送している）

- P1、P2: 発生しない
- P3: 使用する側に渡す（K0）。用途と、送ってある値は、再送を開始する時点で更新する
  - テスト: `a_used_engine_is_set_as_if_it_had_just_started`、`search_turn.rs` の `the_engine_is_kept_for_the_same_settings_and_set_for_others`、`mate.rs` の `the_kept_engine_is_set_again_or_waits_for_other_settings`
- P4: プロセスを強制終了する（K4）。`ready` は、新しいプロセスを起動する
  - テスト: `an_engine_that_fails_the_resend_is_replaced`（プロセスの終了が原因の場合を検査する。書き込みの停滞と、期限の超過が原因の場合のテストはない）
- P5: `ready` は、使用する側に取り消しのエラーを返す。再送のタスクは継続する（K3）。プロセスは終了させない
  - テスト: `an_engine_waits_after_its_resend_was_cancelled`
- P6、P7: 発生しない
- P8: P4 と同じ動作である
  - テスト: `an_engine_that_fails_the_resend_is_replaced`
- P9: 発生しない。`Games` の `start` は、2つの対局者の準備が完了してから、失敗を判定する
- P10、P11、P12: 発生しない

### K3（取り消された再送が継続している）

- P1、P2: 発生しない
- P3: 新しい用途と値で、プロセスを待機させる（K1）
  - テスト: `an_engine_waits_after_its_resend_was_cancelled`
- P4: プロセスを強制終了する（K4）。新しいプロセスは起動しない。テストなし
- P5、P6、P7: 発生しない
- P8: P4 と同じ動作である。テストなし
- P9、P10、P11、P12: 発生しない

### K5（検討の次の探索まで待機している）

- P1: 発生しない。検討は、P12 で取得した後に、P1 の処理を実行する
- P2: 検討と詰み探索の準備では、K5 のプロセスを使用しない。K5 のままである。対局の準備は P10 である
  - テスト: `only_a_game_uses_the_engine_that_waits_for_the_analysis`
- P3、P4、P5: 発生しない
- P6、P7: 発生しない。K5 のプロセスには、待機の時間の上限と数の上限を適用しない
- P8: `Engines` は監視しない。K5 のままで、P10 では使用しない。検討が、プロセスの終了を監視して、イベントを発行する（`docs/state-transitions/engine.md` の P2×E24）
  - テスト: `search_turn.rs` の `an_idle_engine_that_ends_is_reported_and_one_we_end_is_not`（検討がイベントを発行することを検査する。P10 で使用しないことを検査するテストはない）
- P9: 発生しない
- P10: `waiting` から削除して、対局に渡す。対局は用途が異なるので、設定を再送する（K2）。検討は、同じ設定で、別のプロセスを起動する（`analysis.rs` の `replace`）。この起動は、前の起動のリクエストの番号を使用する。フロントエンドは、起動のリクエストを送り直さない。起動している間に届いた検討の開始は、起動の完了を待つ。起動できなかった場合は、前のリクエストの番号で、`EngineExited` を発行する
  - テスト: `only_a_game_uses_the_engine_that_waits_for_the_analysis`、`search_turn.rs` の `an_engine_that_a_game_uses_is_replaced`、`a_replacement_that_fails_is_reported_as_the_end_of_the_engine`
- P11: 発生しない
- P12: `waiting` から削除して、検討に渡す（K0）。先に P10 が発生していた場合は、`None` を返す
  - テスト: `only_a_game_uses_the_engine_that_waits_for_the_analysis`

### K4（終了している）

- P1、P2、P3、P4、P5、P6、P7、P8、P9、P10、P11、P12: 発生しない

## 不変条件

1. 1つのプロセスを、2つの用途が同時に使用しない。プロセスの所有者（`ReadyEngine`）は複製できない。P2、P10、P12 は、`waiting` のロックを保持している間に、プロセスを `waiting` から削除する（`a_waiting_engine_is_used_once_and_only_if_it_loaded_the_same_files`）
2. P2 と P10 で渡すプロセスは、探索していないで、終了していないプロセスだけである。`put_idle` と `fits` の両方が `is_idle` で確認する（`an_engine_that_ended_or_still_searches_is_not_kept`）
3. 使用する側の取り消しでは、設定を再送しているプロセスを終了させない。再送が成功した時点で待機させる（`an_engine_waits_after_its_resend_was_cancelled`）。取り消しのたびにプロセスを終了させると、局面を速く移動するほど、プロセスの起動が増えるためである。起動の途中のプロセスは、取り消しで終了させる（`a_cancelled_start_leaves_no_process`）
4. 送ってある値（`ReadyEngine` の `sent`）には、`options::plan` が決定した値だけを記録する。エンジンが定跡のパスを受け付けるかどうかを確認するために送った値（`check_book_path`）は記録しない。記録すると、次の準備で、読み込んだ定跡が異なると判定して、プロセスを起動し直す。検査するテストは `the_book_path_goes_only_to_an_engine_that_takes_it`（確認した後のプロセスを、起動し直さないで使用できること）である
5. 詰み探索と検討の準備には、K5 のプロセスを渡さない。検討が使用を終了したプロセス（K1）は、渡してよい（`only_a_game_uses_the_engine_that_waits_for_the_analysis`、`a_used_engine_is_set_as_if_it_had_just_started`）

## 設計の判断

- 使用していないプロセスを、終了させないで待機させる。判断した時点の測定（2026-12-12。やねうら王 V9.90 と V9.00、定跡のファイルは493MB）では、起動して最初の `isready` から `readyok` までは3.59秒から3.87秒であった。内訳は、評価関数の読み込みが0.5秒、定跡の読み込みが2.9秒である。動作しているプロセスに値を送って、もう一度 `isready` を送った場合は、0.11秒から0.30秒で、評価関数と定跡を読み込み直さなかった。評価関数のパスを別の値に変更した場合と、やねうら王の他のエンジンは測定していない。測定のデータは、リポジトリに保存していない
- 起動の方法の比較に、ファイルのサイズと更新時刻を含める。同じ測定では、同じパスを送り直しても、エンジンはファイルを読み込み直さなかった。同じパスのまま置き換えたファイルは、プロセスを使用し続けると、置き換える前の内容で動作する
- エンジンの準備は、待機しているプロセスの使用、設定の再送、新しいプロセスの起動の全部を、`ready` の1つの関数で処理する。使用する機能ごとに異なるのは、設定、期限、取り消しの方法だけで、引数で指定する
- 待機の上限と、対局の開始と終了での動作は、`docs/spec/features/game-play.md` の「エンジンの起動と終了」に記載している。詰み探索での動作は、`docs/spec/features/mate-search.md` の「プロセス」に記載している
- 設定の再送では、前に送って今回は送らないオプションだけを既定値で送る。全部のオプションの既定値を送ると、`BookFile` の既定値で、定跡を読み込み直す場合があるためである
- 設定が同じ場合に `isready` を送らない理由は、0.1秒から0.3秒の時間がかかり、エンジンが置換表を削除するためである。検討で局面を移動するたびに送ると、結果の表示が遅くなる
- 待機しているプロセスへの設定の再送に失敗した場合は、準備の失敗にしないで、新しいプロセスを起動する。待機しているプロセスを使用したことが原因で、新しく起動すれば成功した対局を失敗させないためである

## 次に実施する作業

### テストを作成する

テストを作成するファイルは、全部 `src-tauri/src/engine/engines.rs` である。

- K3×P4: 「k3_p4_a_cancelled_resend_that_fails_kills_the_engine」
- K3×P8: 「k3_p8_an_engine_that_ends_during_a_cancelled_resend_does_not_wait」
- K2×P4（期限の超過が原因の場合）: 「k2_p4_a_resend_past_the_deadline_kills_the_engine」
- K1×P2（複数のプロセスが条件を満たす場合）: 「k1_p2_the_engine_that_waited_last_is_used_first」
