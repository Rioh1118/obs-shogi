# 状態遷移表: エンジンのプロセスの待機と貸し出し

対象は `src-tauri/src/engine/pool.rs` の `EnginePool` である。待機しているプロセスは `EnginePool` の `slots` が保持する。プロセスを借りるのは、詰み探索（`src-tauri/src/engine/analysis/mate_search.rs`）、対局（`src-tauri/src/engine/game/start.rs` の `borrow`）、検討（`src-tauri/src/engine/analysis/analyzer.rs` の `borrow`）の3つである。この表は1つのプロセスの状態を記載する。借りた後の探索の状態は、検討は `docs/state-transitions/analysis.md` に、対局は `docs/state-transitions/game-session.md` に、詰み探索は `docs/state-transitions/mate-search.md` に記載している。

確認する動作: 使用していないエンジンのプロセスを、設定が一致する次の用途に貸す場合に、1つのプロセスを2つの用途が同時に使用しないか。使用されないプロセスが残り続けないか。

## 要約

- 「テストなし」の組み合わせは4個である（K2×P4、K2×P8、K3×P4、K3×P8）。全部が、設定の再送が失敗した場合の動作である。影響が最も大きい組み合わせは K2×P4 である。再送が失敗したプロセスを終了させないで残す不具合と、借りる側が新しいプロセスを起動しない不具合を、テストが検出しない
- 一部の分岐にテストがない組み合わせは2個である（K0×P1 の、探索中のプロセスと、終了しているプロセスを終了させる分岐。K1×P2 の、複数のプロセスが条件を満たす場合の順序）
- 「仕様なし」の組み合わせはない
- 次に実施する作業は、作成するテストが6件である

## 状態

| ID  | 名前                           | 条件式                             | 値を設定する箇所       |
| --- | ------------------------------ | ---------------------------------- | ---------------------- |
| K0  | 借りられている                 | 借りる側が保持している             | `take`、`refit` の成功 |
| K1  | 待機している                   | `slots` にある                     | `park`                 |
| K2  | 設定を再送している             | 借りる側が `refit` を待っている    | `refit`                |
| K3  | 取り消された再送が継続している | `refit` が取り消しで返った後である | `refit` の取り消し     |
| K4  | 終了している                   | `EngineRegistry` にない            | `shutdown`、`kill`     |

- K0 のプロセスを保持する変数は、詰み探索は `Inner` の `engine`、対局は `GameSession` の `engines`、検討は `Startup` の `engine_id` である
- K3 では、`refit` が開始したタスクが、`readyok` と、`usinewgame` の書き込みを待っている。借りる側は、プロセスを保持していない
- 詰み探索は、探索が完了したプロセスを、60秒（`mate_search.rs` の `IDLE_LIMIT`）の間は待機させないで保持する。この間のプロセスは K0 である

## イベント

| ID  | 名前                                 | 発生元                               |
| --- | ------------------------------------ | ------------------------------------ |
| P1  | 待機させる                           | 借りる側（`park`）                   |
| P2  | 借りる                               | 借りる側（`take`）                   |
| P3  | 設定の再送の成功                     | `refit` のタスク                     |
| P4  | 設定の再送の失敗                     | `refit` のタスク                     |
| P5  | 借りる側の取り消し                   | `refit` に渡した `CancellationToken` |
| P6  | 待機の時間の上限の経過               | `park` が開始したタスク              |
| P7  | 待機の数の上限の超過                 | 別のプロセスの `park`                |
| P8  | プロセスの終了                       | エンジン                             |
| P9  | 対局の、もう一方の対局者の起動の失敗 | `spawn_players`                      |
| P10 | 対局が、検討のプロセスを借りる       | `take`（`Lender` の `lend`）         |

- P1 を呼び出す箇所は5つである。詰み探索が、保持しているプロセスと一致しない設定で開始した場合（`mate_search.rs`）。詰み探索がプロセスを受け取った時点で、開始が取り消されていた場合（`mate_search.rs` の `hold`）。検討が、別の設定で起動した場合と、エンジンを解除した場合（`analyzer.rs` の `park_or_drop`）。対局を終了した場合（`src-tauri/src/engine/game/session.rs` の `close`）。取り消された再送が成功した場合（`refit`）。検討は、`stop` に `bestmove` を返していないプロセスを、`park` に渡さないで終了させる。対局は、探索の停止を10秒以内（`CLOSE_IDLE_TIMEOUT`）に確認できない場合に、`park` に渡さないで、全部のプロセスを終了させる
- P2 で貸すプロセスは、次の3つを全部満たすプロセスである。起動の方法（`Origin`）が同じである。`Origin` は、実行ファイルのパス、作業フォルダ、評価関数と定跡のパス、評価関数と定跡のファイルのサイズと更新時刻を比較する。送る値のうち、`binding::is_heavy` が真を返すオプションの値が、送ってある値と同じである（`keeps_heavy_values`）。探索していないで、終了していない（`is_idle`）。複数のプロセスが条件を満たす場合は、後に待機させたプロセスを貸す。最後に借りた役割（`Role`）は比較しない
- `binding::is_heavy` が真を返すオプションは3種類である。評価関数と定跡を指定するオプション。型が `string` または `filename` のオプション。既定値がないオプション（型が `button` のオプションを除く）
- P3 の再送は、次の3つのどれかに該当する場合に実行する（`needs_refit`）。最後に借りた役割と異なる。前の用途が対局であった（`after_game`）。送ってある値と、今回送る値が異なる。該当しない場合は、何も送らないで K0 に遷移する。再送する場合は、前に送って今回は送らないオプションを、エンジンが返したオプションの順序で、既定値で送る（`binding::resend`）。次に今回の値を送り、`isready` と `usinewgame` を送る
- P4 は、書き込みの失敗、`readyok` の前のプロセスの終了、上限の時刻の超過である。上限の時刻を指定するのは対局だけである（1局の起動の上限の `START_TIMEOUT`）
- P5 が発生するのは、詰み探索と検討である。詰み探索では、次の開始と中止が、開始を取り消す。検討では、次の起動と、エンジンの解除が、起動を取り消す。対局は、取り消されない `CancellationToken` を渡す
- P10 の条件は4つで、全部を満たす場合に貸す。借りる側が対局である。検討のセッションがなく、検討の開始と停止の処理を実行していない（`search_turn` のロックを待たないで取得できて、`active_session` がない）。プロセスが探索していないで、`stop` に `bestmove` を返していて、他の起動が進行していない（`start_gate` のロックを取得できる）。起動の方法と、`is_heavy` が真を返すオプションの値が同じである
- 4種類のイベントを確認した結果は、次のとおりである。条件が成立しなくなるイベントは P8 である。値を変更しない再初期化は、`needs_refit` が偽の場合の P2 である。処理の途中の利用者の操作は P5 である。処理の失敗は P4 と P9 である

## 遷移

テストは、指定がない場合は `src-tauri/src/engine/pool.rs` にある。全部のテストは、テスト用のエンジンのプロセスを起動する。

### K0（借りられている）

- P1: プロセスが探索中の場合と、終了している場合は、プロセスを終了させる（K4）。他の場合は、待機の一覧に追加する（K1）
  - テスト: 待機の一覧に追加する分岐は、`a_parked_engine_is_lent_to_the_same_role`、`mate_search.rs` と `analyzer.rs` の `the_engine_is_kept_for_the_same_settings_and_parked_for_others`、`session.rs` の `the_next_game_borrows_the_engine_of_the_closed_game` が検査する。プロセスを終了させる分岐を検査するテストは、`pool.rs` にない
- P2、P3、P4、P5、P6、P7: 発生しない。借りられているプロセスは、待機の一覧になく、待機の数に含めない
- P8: プールは処理しない。借りる側が、プロセスの終了を処理する。検討が対局に貸したプロセスが終了した場合は、検討のエンジンの終了として通知しない
  - テスト: `src-tauri/src/engine/analysis/coordinator.rs` の `an_idle_analysis_engine_is_lent_to_a_game_and_another_is_started`
- P9: 起動できた対局者のプロセスを、待機していたプロセスを借りた場合も、待機させないで終了させる（K4）
  - テスト: `src-tauri/src/engine/game/start.rs` の `a_borrowed_engine_is_shut_down_when_the_other_fails`
- P10: 検討が保持しているプロセスだけで発生する。条件を満たす場合は、対局に貸して、対局が設定を再送する（K2）。検討は、同じ設定で、別のプロセスを起動する（`refill`）。この起動は、貸す前の起動のリクエストの番号を使用して、フロントエンドは、起動のリクエストを送り直さない。起動している間に届いた検討の開始は、起動の完了を待つ。起動できなかった場合は、貸す前のリクエストの番号で、`EngineExited` を発行する。条件を満たさない場合は貸さないで、対局は新しいプロセスを起動する
  - テスト: `coordinator.rs` の `an_idle_analysis_engine_is_lent_to_a_game_and_another_is_started`、`a_searching_or_unfit_analysis_engine_is_not_lent`、`an_analysis_engine_with_a_session_is_not_lent`、`a_start_during_the_refill_waits_for_it`、`a_failed_refill_is_reported_as_the_engine_ending` と、`pool.rs` の `only_a_game_borrows_from_the_lender`

### K1（待機している）

- P1: 発生しない
- P2: 条件を満たす場合は、待機の一覧から削除して、借りる側に渡す。借りる側は `refit` を呼び出す。再送する場合は K2 に、再送しない場合は K0 に遷移する。条件を満たさない場合は、待機を継続する
  - テスト: `a_parked_engine_is_lent_to_the_same_role`、`only_an_engine_with_the_same_heavy_values_fits`、`a_parked_engine_is_lent_across_roles_with_the_old_values_reset`、`a_different_origin_or_a_replaced_file_is_not_lent`、`refitting_to_the_same_values_sends_nothing`。複数のプロセスが条件を満たす場合の順序を検査するテストは、`pool.rs` にない
- P3、P4、P5: 発生しない
- P6: 待機の一覧から削除して、プロセスを終了させる（K4）。上限は60秒である（`PARK_LIMIT`）
  - テスト: `an_unused_parked_engine_is_shut_down_after_the_limit`
- P7: 先に待機させたプロセスから、待機の一覧から削除して、終了させる（K4）。上限は2つである（`MAX_PARKED`）
  - テスト: `the_oldest_parked_engine_is_shut_down_over_the_limit`
- P8: プールは、待機しているプロセスの終了を監視しない。次の P2 が、終了しているプロセスを待機の一覧から削除する（K4）。削除するまでは、待機の数に含める
  - テスト: `an_engine_that_ended_while_parked_is_not_lent`
- P9、P10: 発生しない

### K2（設定を再送している）

- P1、P2: 発生しない
- P3: 役割、送ってある値、`after_game` を更新して、借りる側に返す（K0）
  - テスト: `refitting_resets_dropped_values_and_sends_ready_and_new_game`、`refitting_after_a_game_or_another_role_sends_ready_again`、`mate_search.rs` と `analyzer.rs` の `a_light_value_change_is_sent_to_the_same_engine`
- P4: プロセスを強制終了して（K4）、借りる側にエラーを返す。借りる側は、新しいプロセスを起動する。テストなし
- P5: `refit` は、借りる側に取り消しのエラーを返す。再送のタスクは継続する（K3）。プロセスは終了させない
  - テスト: `a_cancelled_refit_parks_the_engine_once_it_is_ready`
- P6、P7: 発生しない
- P8: P4 と同じ動作にする。テストなし
- P9: 発生しない。`spawn_players` は、2つの対局者の起動が完了してから、失敗を判定する
- P10: 発生しない

### K3（取り消された再送が継続している）

- P1、P2: 発生しない
- P3: 更新した役割と値で、プロセスを待機させる（K1）
  - テスト: `a_cancelled_refit_parks_the_engine_once_it_is_ready`
- P4: プロセスを強制終了する（K4）。テストなし
- P5、P6、P7: 発生しない
- P8: P4 と同じ動作にする。テストなし
- P9、P10: 発生しない

### K4（終了している）

- P1、P2、P3、P4、P5、P6、P7、P8、P9、P10: 発生しない

## 不変条件

1. 1つのプロセスを、2つの借りる側に貸さない。P2 は、`slots` のロックを保持している間に、プロセスを待機の一覧から削除する（`a_parked_engine_is_lent_to_the_same_role`）
2. 貸すプロセスは、探索していないで、終了していないプロセスだけである。`park` と `take` の両方が `is_idle` で確認する
3. 借りる側の取り消しでは、プロセスを終了させない。再送が成功した時点で待機させる（`a_cancelled_refit_parks_the_engine_once_it_is_ready`）。取り消しのたびにプロセスを終了させると、局面を速く移動するほど、プロセスの起動が増えるためである
4. 送ってある値（`Applied` の `sent`）には、`binding::bind` が決定した値だけを記録する。エンジンが定跡のパスを受け付けるかどうかを確認するために送った値（`book_path_support`）は記録しない。記録すると、次の再送で、定跡のオプションを既定値に戻して、定跡の読み込みが発生する。この条件を検査するテストは確認していない
5. 詰み探索と検討には、検討が保持しているプロセスを貸さない。検討が待機させたプロセスは、貸してよい（`only_a_game_borrows_from_the_lender`）

## 設計の判断

- 使用していないプロセスを、終了させないで待機させる。判断した時点の測定（2026-12-12。やねうら王 V9.90 と V9.00、定跡のファイルは493MB）では、起動して最初の `isready` から `readyok` までは3.59秒から3.87秒であった。内訳は、評価関数の読み込みが0.5秒、定跡の読み込みが2.9秒である。動作しているプロセスに値を送って、もう一度 `isready` を送った場合は、0.11秒から0.30秒で、評価関数と定跡を読み込み直さなかった。評価関数のパスを別の値に変更した場合と、やねうら王の他のエンジンは測定していない。測定のデータは、リポジトリに保存していない
- 起動の方法の比較に、ファイルのサイズと更新時刻を含める。同じ測定では、同じパスを送り直しても、エンジンはファイルを読み込み直さなかった。同じパスのまま置き換えたファイルは、プロセスを使用し続けると、置き換える前の内容で動作する
- プールは、プロセスを起動する処理を保持しない。上限の時刻と、取り消しの方法が、借りる側ごとに異なるためである。詰み探索は `src-tauri/src/engine/analysis/start.rs` の `start`、対局は `game/start.rs` の `prepare_engine`、検討は `analyzer.rs` の `start_engine` で起動する
- 待機の上限と、対局の開始と終了での動作は、`docs/spec/features/game-play.md` の「エンジンの起動と終了」に記載している。詰み探索での動作は、`docs/spec/features/mate-search.md` の「プロセス」に記載している
- 設定の再送では、前に送って今回は送らないオプションだけを既定値で送る。全部のオプションの既定値を送ると、`BookFile` の既定値で、定跡を読み込み直す場合があるためである
- 設定が同じ場合に `isready` を送らない理由は、0.1秒から0.3秒の時間がかかり、エンジンが置換表を削除するためである。検討で局面を移動するたびに送ると、結果の表示が遅くなる
- 待機しているプロセスへの設定の再送に失敗した場合は、対局の開始を失敗にしないで、新しいプロセスを起動する。プロセスを使用し直したことが原因で、起動すれば成功した対局を失敗させないためである

## 次に実施する作業

### テストを作成する

テストを作成するファイルは、全部 `src-tauri/src/engine/pool.rs` である。

- K2×P4: 「k2_p4_a_failed_refit_kills_the_engine_and_returns_the_error」
- K2×P8: 「k2_p8_an_engine_that_ends_during_the_refit_is_killed」
- K3×P4: 「k3_p4_a_cancelled_refit_that_fails_kills_the_engine」
- K3×P8: 「k3_p8_an_engine_that_ends_during_a_cancelled_refit_is_not_parked」
- K0×P1（プロセスを終了させる分岐）: 「k0_p1_a_searching_or_ended_engine_is_shut_down_instead_of_parked」
- K1×P2（複数のプロセスが条件を満たす場合）: 「k1_p2_the_engine_parked_last_is_lent_first」
