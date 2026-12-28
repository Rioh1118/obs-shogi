# 状態遷移表: 対局のセッション

対象は `src-tauri/src/engine/game/session.rs` の `Runner` と、`src/entities/game-session/model/provider.tsx` の `GameSessionProvider` である。`Runner` は対局の状態を `Phase` に、対局者ごとの探索の状態を `Activity` に保持する。`GameSessionProvider` はフロントエンドが保持する1局の状態を `Session`（`src/entities/game-session/model/session.ts`）に保持する。Tauri コマンドは `src-tauri/src/engine/commands/game.rs` に、対局の一覧を保持する `GameManager` は `src-tauri/src/engine/game/manager.rs` に、1回の探索は `src-tauri/src/engine/game/search.rs` に、手番の進行の監視は `src-tauri/src/engine/game/stall.rs` に、時計は `src-tauri/src/engine/game/clock.rs` にある。

この文書は3つの状態遷移表を記載する。対局の表は `Phase` を扱う。エンジンの表は1つの対局者の `Activity` を扱う。フロントエンドの表は、`GameSessionProvider` が Rust のイベントを受信した場合の動作を扱う。

次の内容はこの文書に記載しない。

- 対局の画面の表示と操作は `docs/spec/features/game-play.md` に記載している
- エンジンの起動と、起動の失敗は、`docs/spec/features/game-play.md` の「エンジンの起動と終了」と「開始できなかった場合」に記載している。起動に失敗した場合は、Rust は対局を作成しない
- 待機しているプロセスを対局に貸す条件は `docs/state-transitions/engine-pool.md` に記載している
- エンジンへの書き込みの順序と上限、プロセスを終了させる方法、エンジンの出力の終了を検出する方法は `docs/state-transitions/engine.md` に記載している
- この文書の G0、G1、G2 は、`docs/state-transitions/game.md` の G0、G1、G2 とは別の状態である。この文書の A0 から A4 は `docs/state-transitions/app.md` の同じ ID の状態とは別の状態である

確認する動作: 指し手、裁定、探索の結果、時計の上限、終局の操作がどの順序で届いても、1回の `go` に対して採用する `bestmove` が1つ以下になり、終局した対局のエンジンが探索を続行しないか。

## 要約

- 組み合わせは3つの表の合計で134個である。対局の表が54個、エンジンの表が50個、フロントエンドの表が30個である
- 「テストなし」の組み合わせは32個である。対局の表が14個、エンジンの表が12個、フロントエンドの表が6個である
- 影響が最も大きい組み合わせは A1×E6 である。エンジンの手番の間に対局を中断すると、フロントエンドは終局のイベントを受信した直後に `close_game` を呼び出すので、毎回この組み合わせになる。`bestmove` を待たないでプロセスを待機させる不具合と、`stop` に `bestmove` を返さないエンジンのプロセスを残す不具合を、テストが検出しない
- 次に影響が大きい組み合わせは G0×E9 と F1×E21 である。G0×E9 は `bestmove win` を返したエンジンを勝ちにする分岐で、`DeclareWin` を使用するテストは1つもない。F1×E21 は対局を開始するたびに発生する。開始を待っている間に届いた最初の手番のイベントを、開始の後に反映する動作を、テストが検出しない
- 一部の分岐にテストがない組み合わせは25個である。該当する項目のテストの行に、検査していない部分を記載している。対局の表は12個（G0×E1、G0×E4、G0×E6、G0×E7、G0×E11、G0×E13、G0×E14、G0×E18、G1×E2、G1×E6、G2×E6、G2×E7）、エンジンの表は12個（A0×E2、A0×E6、A0×E19、A1×E7、A1×E8、A1×E10、A2×E2、A2×E7、A2×E10、A3×E7、A3×E8、A3×E11）、フロントエンドの表は1個（F1×E23）である
- 「仕様なし」の組み合わせは1個である（G1×E4）。裁定を待っている間に Rust が投了を受け取った場合の動作である
- エンジンの表の A2 と A3 の組み合わせ（20個）と、G0×E17 は、対局者の `ponder` が真の場合だけ発生する。フロントエンドは `ponder` に false を送るので、現在のアプリでは発生しない
- エンジンのプロセスを起動するテスト（`session.rs` の `with_an_engine` のモジュールの10件）は、unix だけで実行される。Windows ではエンジンのプロセスを使用する組み合わせを、テストが検査しない
- 次に実施する作業は、作成するテストが29件、決定する事項が2件、画面で動作確認する事項が2件である

## 状態（対局）

| ID  | 名前               | 条件式                     | 値を設定する箇所           |
| --- | ------------------ | -------------------------- | -------------------------- |
| G0  | 指し手を待っている | `Phase::Thinking { side }` | `start`、`accept_continue` |
| G1  | 裁定を待っている   | `Phase::AwaitingRuling`    | `decide_move`              |
| G2  | 終局               | `Phase::Over { result }`   | `finish`                   |

- 対局の開始（`start_game`）は、エンジンの起動が成功した後に、G0 の対局を作成する。最初の手番は開始局面（`start_sfen`）の手番と、`initial_moves` の数から計算する（`derive_side_after`。テストは `side_to_move_comes_from_the_sfen` と `initial_moves_flip_the_side_to_move`）。`TurnChanged` を発行して、手番の対局者がエンジンの場合は `position` と `go` を送る（A1）。その後に、対局を `GameManager` の `sessions` に追加して、対局の ID を返す
- G0 は手番の側（`side`）を保持する。G0 の間の時計の状態は `turn_clock`（`TurnClock`）が保持する。`Running` は、手番の側の時計が動作している状態である。`Settling` は、手番の側のエンジンが停止した探索の `bestmove` を返すのを待っていて、時計が動作していない状態である
- G1 は指した側（`last_mover`）、決定した指し手（`usi_move`）、エンジンが `bestmove` と一緒に返した先読みの指し手（`ponder_move`）、G1 に遷移した時刻（`since`）を保持する。先読みは相手の手番の間にエンジンに探索させる動作である
- G2 は対局の結果（`GameResult` の `winner`、`reason`、`detail`）を保持する。`reason`（`GameOverReason`）は7種類である（`Resign`、`DeclareWin`、`Timeout`、`EngineFailure`、`Rule`、`Aborted`、`RulingTimeout`）。G2 から他の状態には遷移しない。G2 に遷移する処理（`finish`）は、時計が動作していた場合に、手番の経過時間をその側の時計から減らして、`Over` で時計を渡す
- G1 と G2 では、時計は動作しない（不変条件4）

## イベント（対局）

| ID  | 名前                            | 発生元                           |
| --- | ------------------------------- | -------------------------------- |
| E1  | `submit_game_move`              | フロントエンド（人の指し手）     |
| E2  | `continue_game`                 | フロントエンド（裁定）           |
| E3  | `end_game_by_rule`              | フロントエンド（裁定）           |
| E4  | `resign_game`                   | フロントエンド（投了）           |
| E5  | `abort_game`                    | フロントエンド（中断）、E6       |
| E6  | `close_game`                    | フロントエンド、アプリの終了     |
| E7  | `bestmove`（指し手）            | 探索のタスク（`Move`）           |
| E8  | `bestmove resign`               | 探索のタスク（`Resign`）         |
| E9  | `bestmove win`                  | 探索のタスク（`DeclareWin`）     |
| E10 | 探索の失敗                      | 探索のタスク（`Failed`）         |
| E11 | 停止した探索の `bestmove`       | 探索のタスク（`StoppedCleanly`） |
| E12 | `stop` に `bestmove` を返さない | 探索のタスク（`StopTimedOut`）   |
| E13 | `info`                          | 探索のタスク                     |
| E14 | 手番の側の時間切れ              | `on_tick`（`has_expired`）       |
| E15 | 裁定の上限の経過                | `on_tick`（`RULING_TIMEOUT`）    |
| E17 | 探索の停止の上限の経過          | `on_tick`（`SETTLE_TIMEOUT`）    |
| E18 | 手番の経過時間の上限の経過      | `on_tick`（`stalled_turn`）      |
| E20 | 上限に該当しない定期の処理      | `on_tick`                        |

- E1 から E6 は Tauri コマンドである（`src-tauri/src/engine/commands/game.rs`）。対局の Tauri コマンドは9個で、残りは `start_game`、`get_game_state`、`list_games` である。`get_game_state` と `list_games` は状態を変更しない
- E1 から E6 は、`GameManager` が ID の対局を `sessions` から取得できない場合に、`Runner` に届かないで拒否される。理由は2種類である。対局を終了する処理（E6）の途中の場合は `the game is being closed` で、他の場合は `unknown game` である（`manager.rs` の `a_game_being_closed_is_not_reported_as_unknown`）。E6 が成功した後の対局は `unknown game` で拒否する
- E6 を呼び出す箇所はフロントエンドの3か所と、アプリの終了である。フロントエンドは終局のイベントを受信した時点（F2×E25）、`closeSession`、開始を待っている間に `closeSession` を実行した対局の開始が成功した時点で呼び出す。アプリの終了では、`GameManager` の `close_all` が全部の対局に実行する
- E7 から E13 は、探索のタスク（`search.rs` の `run_search`）が `Runner` に送る。1つの探索のタスクは0個以上の `info` の後に、結果（`SearchOutcome`）を1つだけ送る。E7 から E12 を指し手として採用するかどうかは、その時点の `Activity` で決定する。この表は `Phase` の変化を記載して、`Activity` の変化は「遷移（エンジン）」に記載する
- E10 の原因は3つである。探索を開始できない失敗（`position` と `go` の書き込みの失敗、前の探索の終了を待つ上限の経過、エンジンの出力が終了した後の拒否）。`bestmove` を返す前の、エンジンの出力の終了。探索を停止する処理の失敗のうち、書き込みの上限の超過ではない失敗（`search.rs` の `a_stop_answer_does_not_collapse_its_endings`）
- E11 と E12 は取り消された探索の結果である。探索のタスクは取り消されると `stop` を送って、`bestmove` を `SEARCH_STOP_GRACE` まで待つ。返った場合が E11 である。返らない場合と、`stop` の書き込みが上限を超えた場合が E12 である（`search.rs` の `a_stop_that_could_not_be_written_in_time_is_an_unanswered_stop`）。取り消しと同時にエンジンが `bestmove` を返した場合は、E7、E8、E9 として届く
- E13 は、探索のタスクが `UPDATE_INTERVAL` ごとに間引いて送る（`UpdatePacer`）。最初の `info` はすぐに送る。間隔の中で届いた `info` は結果に反映して保持して、間隔が経過した時点、または `bestmove` の結果を送る前に送る。`run_loop` は、探索のタスクが送る結果と、イベントの発行を、1つのキューで順に処理する。イベントの発行が停滞すると、`bestmove` の処理が遅れる
- E14、E15、E17、E18、E20 は、`tick_loop` が `TICK` ごとに送る `Command::Tick` の処理（`on_tick`）の分岐である。G0 では E17 と E18（`stalled_turn`）、E14 の順序で判定して、どれにも該当しない場合が E20 である。G1 では E15 だけを判定する
- E18 の条件は2つで、手番の対局者がエンジンで、時計が動作している場合だけ判定する。1つ目は、手番の経過時間が残りの持ち時間と秒読みの合計に `HARD_TURN_LIMIT` を加算した時間以上であることである。2つ目は、そのエンジンがその対局で `info` を1回以上返していて（`has_spoken`）、手番の経過時間と、`last_progress` からの経過時間が、両方 `SEARCH_GRACE` 以上であることである。`last_progress` を更新するのは、手番の時計の開始（`begin_turn`）と、G0×E13 で `SearchInfo` を発行する場合の2か所である
- E16（`req` が一致しない探索の結果）と E19（対局の終局）は「イベント（エンジン）」に記載している
- 4種類のイベントを確認した結果は、次のとおりである。条件が成立しなくなるイベントは、E10（エンジンのプロセスの終了）と E15（フロントエンドが裁定を返さない場合）である。値を変更しない再初期化はない。対局は開始し直さない。処理の途中の利用者の操作は E4、E5、E6 である。処理の失敗は E10、E12、E17、E18 と、E1 と E2 の拒否である。Rust がイベントを発行できなかった場合は、ログを出力して、発行し直さない。フロントエンドがイベントを受信できなかった場合の動作は、`docs/spec/features/game-play.md` の「実装していない動作」に記載している

## 遷移（対局）

テストは、指定がない場合は `src-tauri/src/engine/game/session.rs` にある。`with_an_engine` と記載したテストは同じファイルの `with_an_engine` のモジュールにあり、テスト用のエンジン（シェルスクリプト）のプロセスを起動する。他のテストはエンジンのプロセスを使用しない。`manager.rs`、`stall.rs`、`search.rs` は `src-tauri/src/engine/game/` のファイルである。

### G0（指し手を待っている）

- E1: 手番の側が人で、指し手の形式が正しい場合は、手番の経過時間を時計から減らして、G1 に遷移して、`MoveDecided` を発行する。減らした結果が時間切れの場合は、G2（`Timeout`、相手の勝ち）に遷移して、`MoveDecided` を発行しないで、拒否を返す。手番ではない側の指し手、エンジンの対局者の指し手、形式が正しくない指し手は拒否して、G0 のままにする。Rust が検査するのは指し手の形式だけで、合法手であるかどうかは検査しない
  - テスト: `a_decided_move_stops_the_game_until_the_app_rules_on_it`、`a_move_from_the_side_not_to_move_is_refused`、`a_seat_played_by_an_engine_refuses_human_moves_and_resignations`、`a_move_that_the_clock_beat_is_not_reported_as_taken`。形式が正しくない指し手を E1 で拒否することを検査するテストは、`session.rs` にない。形式の検査（`validate_usi_move`）は、`src-tauri/src/engine/game/input.rs` の `move_shape_is_checked_but_legality_is_not` が検査する。`MoveDecided` の `elapsed_ms` の値を検査するテストはない
- E2: 拒否する（`not awaiting a ruling`）。G0 のままである
  - テスト: `continue_is_refused_outside_a_ruling`
- E3: G2（`Rule`）に遷移する。勝者と説明は、受け取った値にする。`Phase` が G1 であるかどうかは検査しない。現在のフロントエンドが E3 を送るのは、E23 を受信した後だけである
  - テスト: `a_long_detail_is_trimmed_instead_of_refused`
- E4: 人の対局者の投了は G2（`Resign`、相手の勝ち）に遷移する。エンジンの対局者の投了は拒否する。投了した側が手番の側であるかどうかは検査しない
  - テスト: `resign_gives_the_win_to_the_opponent`、`a_seat_played_by_an_engine_refuses_human_moves_and_resignations`。手番ではない側の人の投了を検査するテストはない
- E5: G2（`Aborted`、勝敗なし）に遷移する
  - テスト: `abort_finishes_without_a_winner`
- E6: 対局を中断して（E5 と同じ動作）、G2 の E6 の動作を実行する。他の Tauri コマンドが同じ対局を処理している間に届いた場合は、対局の中断だけを実行して、拒否する（`the game is busy and could not be closed`）。対局は `GameManager` の `sessions` に残る
  - テスト: `manager.rs` の `a_borrowed_game_is_refused_and_kept_in_the_ledger`。拒否と、対局が `sessions` に残ることを検査している。中断の結果は検査していない
- E7: 手番の側の、指し手の探索（A1）が返した `bestmove` だけを、指し手として処理する。形式が正しい場合は、E1 と同じ処理（`decide_move`）で G1 に遷移して、`MoveDecided` を発行する。形式が正しくない場合は、G2（`EngineFailure`、相手の勝ち）に遷移する。エンジンの時計が0になった後の指し手は、`enforce_engine_timeout` が偽の場合は採用して、真の場合は G2（`Timeout`、相手の勝ち）に遷移する。A2 と A3 が返した場合は、`Phase` を変更しない
  - テスト: `a_move_from_a_live_search_is_taken`、`a_move_from_a_stopped_search_is_not_taken`、`a_bestmove_from_the_side_that_is_only_pondering_is_not_taken`、`an_engine_never_loses_on_time_unless_the_app_asked_for_it`、`with_an_engine` の `an_engine_bestmove_becomes_the_move_and_waits_for_the_ruling`。形式が正しくない `bestmove` の分岐と、`enforce_engine_timeout` が真の場合を検査するテストはない
- E8: 手番の側の A1 が返した場合は、G2（`Resign`、相手の勝ち）に遷移する。A2 と A3 が返した場合は、`Phase` を変更しない
  - テスト: `a_resign_from_a_live_search_ends_the_game`、`a_resign_from_a_stopped_search_does_not_end_the_game`
- E9: 手番の側の A1 が返した場合は、G2（`DeclareWin`、返した側の勝ち）に遷移する。入玉宣言の条件は検査しない。条件を検査する今後の要件は `docs/spec/features/game-play.md` の「入玉宣言」に記載している。A2 と A3 が返した場合は、`Phase` を変更しない。テストなし
- E10: 返した側の `Activity` に関係なく、G2（`EngineFailure`、返した側の相手の勝ち）に遷移する。説明は、探索のタスクが渡した失敗の文にする
  - テスト: `with_an_engine` の `an_engine_that_exits_while_searching_ends_the_game`。A1 と A2 の2つの場合を検査している
- E11: `Phase` を変更しない。G0 では A3 だけで発生する。A3 が探索の再開（`restart`）を保持していて、手番の側の場合は、時計を開始して（`TurnClock::Running`）、`position` と `go` を送る
  - テスト: `with_an_engine` の `a_missed_ponder_is_stopped_and_its_bestmove_is_not_taken`。時計を開始することを検査するテストはない
- E12: G2（`EngineFailure`、返さなかった側の相手の勝ち）に遷移する。説明は `Stall::NotStopping` の文にする。G0 では A3 だけで発生する
  - テスト: `with_an_engine` の `an_engine_that_ignores_stop_loses_and_gets_no_gameover`、`an_engine_that_will_not_stop_is_not_marked_idle`
- E13: 手番の側の、実行中の探索（A1）の `info` の場合は、`SearchInfo` を発行して、`last_progress` を更新する。手番ではない側の `info`（A2）と、停止を待っている探索の `info`（A3）は破棄する。どの場合も、その対局者の `has_spoken` を真にする
  - テスト: `info_from_the_side_that_is_only_pondering_is_not_shown`、`info_from_a_stopped_search_is_not_shown`、`with_an_engine` の `an_engine_bestmove_becomes_the_move_and_waits_for_the_ruling`、`the_last_info_before_the_bestmove_is_not_held_back`。`info_from_a_stopped_search_is_not_shown` は、`Activity` が `Searching` で、`req` が一致しない `info` を破棄することを検査している。`Activity` が `Stopping` の状態から検査するテストはない
- E14: 手番の側が持ち時間と秒読みを全部使用していて、その側の時間切れが成立する場合に、G2（`Timeout`、相手の勝ち）に遷移する。人の時間切れは常に成立する。エンジンの時間切れは、`enforce_engine_timeout` が真の場合だけ成立する（`timeout_enforced`）。時計が動作していない間（`TurnClock::Settling`）は判定しない
  - テスト: `running_out_of_time_ends_the_game`、`an_engine_never_loses_on_time_unless_the_app_asked_for_it`、`settling_never_runs_the_clock_out`。`enforce_engine_timeout` が真の場合を検査するテストはない
- E15: 発生しない。裁定の上限は G1 だけで判定する
- E17: 停止した探索の `bestmove` を待っている時間（`TurnClock::Settling`）が `SETTLE_TIMEOUT` 以上の場合に、G2（`EngineFailure`、手番の側の相手の勝ち）に遷移する。説明は `Stall::NotStopping` の文にする。手番の対局者が人であるか、エンジンであるかに関係なく判定する
  - テスト: `settling_forever_ends_the_game`、`stall.rs` の `a_stalled_turn_says_which_kind_of_stall_it_is`
- E18: 「イベント（対局）」に記載した2つの条件のどちらかに該当する場合に、G2（`EngineFailure`、手番の側の相手の勝ち）に遷移する。説明は `Stall::NotAnswering` の文にする。`enforce_engine_timeout` は使用しない
  - テスト: `the_last_resort_limit_reaches_an_engine_that_never_spoke`、`stall.rs` の `an_engine_that_never_prints_info_is_not_called_unresponsive`、`a_silent_engine_is_caught_without_waiting_out_the_clock`、`a_human_taking_a_long_think_is_never_called_unresponsive`、`an_engine_that_keeps_talking_is_not_called_unresponsive`、`talking_forever_still_hits_the_hard_limit`。`info` が届かない条件で、`on_tick` が終局にすることを検査するテストは、`session.rs` にない
- E20: 前回の発行から `CLOCK_EMIT_INTERVAL` 以上が経過している場合に、`ClockUpdated` を発行する。`Phase` を変更しない。テストなし

### G1（裁定を待っている）

- E1: 拒否する（`PENDING_RULING`）。G1 のままである。`Runner` の `moves` を変更しない
  - テスト: `a_move_during_a_pending_ruling_is_refused_differently`、`a_decided_move_stops_the_game_until_the_app_rules_on_it`
- E2: 受け取った指し手の列を検査する。検査は4つである。`Runner` の `moves` に指し手を1つ追加した列であること（長さと、先頭からの一致）。末尾が決定した指し手であること。列の長さから計算した手番が、次の手番と一致すること。決定した指し手の形式が正しいこと。4つ目の検査は G1 に遷移する前に同じ検査（`validate_usi_move`）に合格しているので、拒否の原因にならない。合格した列が `MAX_PLIES` より長い場合は、拒否しないで、G2（`Rule`、勝敗なし）に遷移する。他の場合は、`moves` を受け取った列に置き換えて、G0（次の手番）に遷移して、次の手番の対局者の探索を開始して（「遷移（エンジン）」の E2）、`TurnChanged` を発行する。検査に合格しない列は拒否して、G1 のままにする。フロントエンドが列を修正しない場合は、E15 で終局する
  - テスト: `continue_hands_the_turn_over_and_takes_the_app_move_list`、`a_ruling_must_carry_the_whole_move_list`、`continue_is_refused_when_the_list_does_not_end_with_the_decided_move`、`continue_is_refused_when_the_move_count_does_not_match_the_next_side`、`the_longest_startable_game_can_still_take_a_move`、`taking_a_ruling_stops_the_clock_until_the_search_starts`。`TurnChanged` を発行することを検査するテストはない
- E3: G2（`Rule`）に遷移する。勝者と説明は、受け取った値にする
  - テスト: `end_by_rule_finishes_and_records_who_won`、`with_an_engine` の `an_idle_engine_gets_gameover_when_the_game_ends`
- E4: 仕様なし。現在の動作は G0 の E4 と同じで、人の対局者の投了を、G2（`Resign`、相手の勝ち）にする。仕様書は、裁定を待っている間は投了を押せないことを記載している（`docs/spec/features/game-play.md` の「対局の操作」）。Rust が G1 で投了を受け取った場合の動作は記載していない。テストなし
- E5: G2（`Aborted`、勝敗なし）に遷移する。テストなし
- E6: 対局を中断して（E5 と同じ動作）、G2 の E6 の動作を実行する
  - テスト: `with_an_engine` の `the_next_game_borrows_the_engine_of_the_closed_game`。エンジンのプロセスが待機して、次の対局が借りることを検査している。中断の結果は検査していない
- E7、E8、E9: `Phase` を変更しない。G1 では、先読みしているエンジン（A2）が返した場合だけ発生する。テストなし
- E10: G2（`EngineFailure`、返した側の相手の勝ち）に遷移する。G1 では A2 だけで発生する。テストなし
- E11、E12: 発生しない。G1 には、取り消された探索がない。探索を取り消すのは、G1×E2 の処理と、G2 への遷移だけである
- E13: 破棄する。G1 には手番の側がない。その対局者の `has_spoken` は真にする。テストなし
- E14: 発生しない。G1 では時計が動作しない
  - テスト: `ruling_never_runs_the_clock_out`、`no_clock_is_running_while_the_app_is_ruling`
- E15: G1 に遷移してから `RULING_TIMEOUT` 以上が経過した場合に、G2（`RulingTimeout`、勝敗なし）に遷移する。G1 では時計が動作しないので、対局者の持ち時間は減らない
  - テスト: `a_ruling_that_never_comes_back_ends_the_game_as_an_app_failure`
- E17、E18: 発生しない。手番の進行の監視（`stalled_turn`）は G0 だけで判定する
- E20: 何も発行しない。`ClockUpdated` を発行するのは G0 だけである。テストなし

### G2（終局）

- E1、E2、E3、E4、E5: 拒否する（`ALREADY_OVER`）。対局の結果を変更しない
  - テスト: `a_finished_game_refuses_every_move_and_verdict_the_same_way`、`end_by_rule_finishes_and_records_who_won`
- E6: `Runner` の状態を変更しない。探索の停止を `CLOSE_IDLE_TIMEOUT` まで待つ。全部の対局者の探索の停止を確認できた場合は、エンジンのプロセスを待機させる。確認できない場合は、その対局の全部のエンジンのプロセスを終了させる（「遷移（エンジン）」の E6）。対局を `GameManager` の `sessions` から削除する
  - テスト: `manager.rs` の `a_borrowed_game_is_refused_and_kept_in_the_ledger`。人と人の対局で、中断した後の対局を終了できることを検査している。エンジンのプロセスを待機させる動作と、終了させる動作は検査しない
- E7、E11: `Phase` と対局の結果を変更しない。終局の時点で探索していたエンジンが `bestmove` を返した場合に発生する。そのエンジンに `gameover` を送る（「遷移（エンジン）」）
  - テスト: `a_bestmove_after_the_game_ended_returns_the_engine_to_idle`、`with_an_engine` の `ending_the_game_during_a_search_writes_gameover_after_the_stop`。1つ目は E7 のテストで、エンジンの状態が A0 に遷移することだけを検査している。2つ目は E11 のテストである
- E8、E9、E10: E7 と同じ動作にする。投了、入玉宣言、探索の失敗を、対局の結果に反映しない。テストなし
- E12: `Phase` と対局の結果を変更しない。そのエンジンに `gameover` を送らない
  - テスト: `with_an_engine` の `ending_the_game_during_a_search_that_ignores_stop_writes_no_gameover`
- E13: 破棄する。テストなし
- E14、E15、E17、E18、E20: 発生しない。`finish` が `stop_ticks` を取り消して、`tick_loop` が終了する。取り消しの前に送られた `Command::Tick` が届いた場合も、`on_tick` は G2 で何も実行しない
  - テスト: `ending_the_game_stops_the_tick`、`no_clock_is_running_after_the_game_is_over`

## 状態（エンジン）

| ID  | 名前                 | 条件式                              | 値を設定する箇所               |
| --- | -------------------- | ----------------------------------- | ------------------------------ |
| A0  | 探索していない       | `Activity::Idle`                    | `on_search_outcome`            |
| A1  | 指し手を探索している | `SearchKind::Search` の `Searching` | `spawn_search`、`hand_turn_to` |
| A2  | 先読みしている       | `SearchKind::Ponder` の `Searching` | `spawn_search`                 |
| A3  | 停止を待っている     | `Activity::Stopping`                | `stop_then_start`              |
| A4  | 応答しない           | `Activity::Unresponsive`            | `on_search_outcome`            |

- この表は1つの対局者の状態である。人の対局者は常に A0 である。人の対局者にはエンジンのプロセスがないので、探索を開始しない
- A1 と A2 は探索の番号（`req`）と、取り消しに使用する `CancellationToken` を保持する。A3 は `req` と、`bestmove` が届いた後に探索を開始し直すかどうか（`restart`）を保持する
- `Phase` と `Activity` の組み合わせのうち、発生する組み合わせは次のとおりである。G0 では、手番の側は A0（人の対局者）、A1、A3 のどれかで、手番ではない側は A0 または A2 である。G1 では、指した側は A0 で、相手は A0 または A2 である。G2 では A0 から A4 の全部が発生する。A4 は G2 だけで発生する
- A2 と A3 は、対局者の `ponder` が真の場合だけ発生する。フロントエンドは `ponder` に false を送るので（`docs/spec/features/game-play.md` の「実装していない動作」）、現在のアプリでは発生しない。A4 は `ponder` が偽の場合も発生する。終局の時点で探索していたエンジンが、`stop` に `bestmove` を返さない場合である

## イベント（エンジン）

| ID  | 名前                            | 発生元                           |
| --- | ------------------------------- | -------------------------------- |
| E2  | `continue_game`                 | フロントエンド（裁定）           |
| E6  | `close_game`                    | フロントエンド、アプリの終了     |
| E7  | `bestmove`（指し手）            | 探索のタスク（`Move`）           |
| E8  | `bestmove resign`               | 探索のタスク（`Resign`）         |
| E9  | `bestmove win`                  | 探索のタスク（`DeclareWin`）     |
| E10 | 探索の失敗                      | 探索のタスク（`Failed`）         |
| E11 | 停止した探索の `bestmove`       | 探索のタスク（`StoppedCleanly`） |
| E12 | `stop` に `bestmove` を返さない | 探索のタスク（`StopTimedOut`）   |
| E16 | `req` が一致しない探索の結果    | 探索のタスク                     |
| E19 | 対局の終局                      | `finish`                         |

- E2 を `Runner` が受け付けるのは G1 だけである（G1×E2）。次の手番の対局者と、指した側の対局者で、動作が異なる
- E6 は最初に対局を中断するので（G0×E6、G1×E6）、この表の E6 の項目は E19 の後の動作である
- E7 から E12 は、結果の `req` が、その対局者の `Activity` が保持する `req` と一致する結果である。一致しない結果が E16 である
- E19 は、G0 または G1 から G2 への遷移（`finish`）である。発生元は「遷移（対局）」で G2 に遷移する全部の項目である
- 4種類のイベントを確認した結果は、次のとおりである。条件が成立しなくなるイベントは E10 である。値を変更しない再初期化は、A2×E2 の `ponderhit` である。`req` と探索のタスクを変更しないで、A1 に遷移する。処理の途中の利用者の操作は、E4、E5、E6 が発生元の E19 である。処理の失敗は E10、E12、`ponderhit` の書き込みの失敗（A2×E2）、`gameover` の書き込みの失敗（A0×E19）である

## 遷移（エンジン）

テストは、指定がない場合は `src-tauri/src/engine/game/session.rs` にある。`with_an_engine` と記載したテストはテスト用のエンジンのプロセスを起動する。

### 全部の状態

- E16: 発生しない。1つの探索のタスクは結果を1つだけ送り、`Activity` は結果が届くまで同じ `req` を保持する。コードには、届いた場合の分岐がある。この分岐は `Activity` と `Phase` を変更しないで、結果を破棄する。この分岐を検査するテストは `session.rs` にない

### A0（探索していない）

- E2: 次の手番の対局者の場合は、時計を開始して（`TurnClock::Running`）、エンジンであれば `position` と `go` を送る（A1）。指した側の対局者の場合は、エンジンの `ponder` が真で、E7 の `bestmove` が先読みの指し手を含んでいたときだけ、その指し手を追加した局面の `position` と `go ponder` を送る（A2）。他の場合は A0 のままである
  - テスト: `continue_hands_the_turn_over_and_takes_the_app_move_list`、`handing_the_turn_covers_every_activity`、`with_an_engine` の `a_ponder_hit_sends_ponderhit_and_takes_that_bestmove`。3つ目は `go ponder` を送ることを検査している。次の手番の対局者がエンジンの場合に、`position` と `go` を送ることを検査するテストはない。対局の開始の時点の `go` は `an_engine_bestmove_becomes_the_move_and_waits_for_the_ruling` が検査する
- E6: プロセスを待機させる（`park`）。待機と貸し出しの条件は `docs/state-transitions/engine-pool.md` に記載している。もう一方の対局者の探索の停止を確認できない場合は、待機させないで終了させる
  - テスト: `with_an_engine` の `the_next_game_borrows_the_engine_of_the_closed_game`。終了させる分岐を検査するテストはない
- E7、E8、E9、E10、E11、E12: 発生しない。A0 の対局者には、実行中の探索のタスクがない
- E19: エンジンに `gameover` を送る。送る時点は `Over` を発行した後である。値は、勝敗なしの場合は `draw`、その対局者の勝ちの場合は `win`、負けの場合は `lose` である。書き込みが失敗した場合は、警告のログだけを出力する。人の対局者には何も送らない
  - テスト: `with_an_engine` の `an_idle_engine_gets_gameover_when_the_game_ends`。`Over` の発行と `gameover` の書き込みの順序を検査するテストはない

### A1（指し手を探索している）

- E2: 発生しない。G1 には A1 の対局者がいない（不変条件1）。コードには、届いた場合の分岐がある。この分岐は警告のログを出力して、探索を取り消して、A3 に遷移して、探索の再開を保持する
  - テスト: `handing_the_turn_covers_every_activity`
- E6: `CLOSE_IDLE_TIMEOUT` までに `bestmove` が届いて A0 になった場合は、A0 の E6 の動作にする。届かない場合は、その対局の全部のエンジンのプロセスを終了させる（`shutdown_each`）。テストなし
- E7: A0 に遷移する。G0 で手番の側の場合は、指し手として処理する（G0×E7）。G2 の場合は `gameover` を送る
  - テスト: `a_move_from_a_live_search_is_taken`、`a_bestmove_after_the_game_ended_returns_the_engine_to_idle`、`with_an_engine` の `an_engine_bestmove_becomes_the_move_and_waits_for_the_ruling`。2つ目は G2 のテストで、A0 に遷移することだけを検査している。G2 で E7 を受け取った後に `gameover` を送ることを検査するテストはない
- E8: A0 に遷移する。G0 で手番の側の場合は、G2（`Resign`）に遷移して、A0 の E19 の動作で `gameover` を送る。G2 の場合は `gameover` を送る
  - テスト: `a_resign_from_a_live_search_ends_the_game`。終局の理由と勝者を検査する。A0 に遷移することと、`gameover` を送ることを検査するテストはない
- E9: A0 に遷移する。G0 で手番の側の場合は、G2（`DeclareWin`）に遷移して、A0 の E19 の動作で `gameover` を送る。G2 の場合は `gameover` を送る。テストなし
- E10: A0 に遷移する。G0 の場合は、G2（`EngineFailure`）に遷移して、A0 の E19 の動作で `gameover` を送る。エンジンの出力が終了している場合は、この書き込みは失敗する
  - テスト: `with_an_engine` の `an_engine_that_exits_while_searching_ends_the_game`。終局の理由と勝者を検査する。A0 に遷移することは検査しない
- E11: A0 に遷移して、`gameover` を送る。A1 の探索を取り消すのは E19 だけなので、G2 だけで発生する
  - テスト: `with_an_engine` の `ending_the_game_during_a_search_writes_gameover_after_the_stop`
- E12: A4 に遷移する。`gameover` を送らない。G2 だけで発生する
  - テスト: `with_an_engine` の `ending_the_game_during_a_search_that_ignores_stop_writes_no_gameover`、`an_engine_that_will_not_stop_is_not_marked_idle`。2つ目は G0 の `Runner` に E12 を渡して、A4 に遷移して G2 になることを検査している
- E19: 探索を取り消す。`Activity` は A1 のままである。探索のタスクが `stop` を送る。`gameover` は、この時点では送らない。この後に、E7、E8、E9、E10、E11、E12 のどれかが届く
  - テスト: `stopping_a_search_cancels_it_and_sets_the_right_restart`、`with_an_engine` の `ending_the_game_during_a_search_writes_gameover_after_the_stop`

### A2（先読みしている）

- E2: 次の手番の対局者の場合だけ発生する。決定した指し手が先読みの指し手と一致する場合は、`ponderhit` を送って、探索を続行して（A1）、時計を開始する。一致しない場合は、探索を取り消して、A3 に遷移して、探索の再開を保持する。時計は開始しない。`ponderhit` の書き込みが失敗した場合は、一致しない場合と同じ動作にする
  - テスト: `a_ponder_that_missed_is_stopped_and_restarted`、`with_an_engine` の `a_ponder_hit_sends_ponderhit_and_takes_that_bestmove`、`a_missed_ponder_is_stopped_and_its_bestmove_is_not_taken`。`ponderhit` の書き込みが失敗した場合を検査するテストはない
- E6: A1 の E6 と同じ動作にする。テストなし
- E7: A0 に遷移する。手番の側ではないので、指し手として処理しない。G2 の場合は `gameover` を送る
  - テスト: `a_bestmove_from_the_side_that_is_only_pondering_is_not_taken`。手番ではない側の `Activity` を、`kind` が `SearchKind::Search` の `Searching` にして検査している。`kind` が `SearchKind::Ponder` の状態から検査するテストはない
- E8、E9: A0 に遷移する。投了と入玉宣言を、対局の結果に反映しない。G2 の場合は `gameover` を送る。テストなし
- E10: A0 に遷移する。G0 と G1 の場合は、G2（`EngineFailure`、先読みしていた側の相手の勝ち）に遷移する
  - テスト: `with_an_engine` の `an_engine_that_exits_while_searching_ends_the_game`。先読みのエンジンが終了した場合の、終局の理由と勝者を検査する。A0 に遷移することと、G1 の場合は検査しない
- E11、E12: A1 と同じ動作にする。G2 だけで発生する。テストなし
- E19: A1 と同じ動作にする。テストなし

### A3（停止を待っている）

- E2: 発生しない。G1 には A3 の対局者がいない。コードには、届いた場合の分岐がある。この分岐は探索の再開（`restart`）を真にする
  - テスト: `handing_the_turn_covers_every_activity`
- E6: A1 の E6 と同じ動作にする。テストなし
- E7、E8、E11: A0 に遷移する。結果を採用しない。E7 と E8 は、取り消しと同時にエンジンが `bestmove` を返した場合である。G0 で、探索の再開を保持していて、手番の側の場合は、時計を開始して、現在の局面の `position` と `go` を送る（A1）。G2 の場合は `gameover` を送る
  - テスト: `a_move_from_a_stopped_search_is_not_taken`、`a_resign_from_a_stopped_search_does_not_end_the_game`、`with_an_engine` の `a_missed_ponder_is_stopped_and_its_bestmove_is_not_taken`。G2 で `gameover` を送ることを検査するテストはない
- E9: E7 と同じ動作にする。テストなし
- E10: A0 に遷移する。G0 の場合は、G2（`EngineFailure`、相手の勝ち）に遷移する。G2 の場合は `gameover` を送る。テストなし
- E12: A4 に遷移する。G0 の場合は、G2（`EngineFailure`、相手の勝ち）に遷移する。`gameover` を送らない
  - テスト: `with_an_engine` の `an_engine_that_ignores_stop_loses_and_gets_no_gameover`
- E19: 探索の再開（`restart`）を偽にする。A3 のままである。`gameover` は、E7、E8、E9、E10、E11 が届いた時点で送る
  - テスト: `stopping_a_search_cancels_it_and_sets_the_right_restart`

### A4（応答しない）

- E2: 発生しない。A4 は G2 だけで発生して、G2 は E2 を拒否する。コードには、届いた場合の分岐がある。この分岐は G2（`EngineFailure`、相手の勝ち）に遷移して、`TurnChanged` を発行しない
  - テスト: `handing_the_turn_covers_every_activity`、`handing_the_turn_to_an_unresponsive_engine_ends_the_game_and_stops_there`
- E6: 探索が停止した対局者として数える。プロセスを `park` に渡す。`park` は、探索していないプロセスだけを待機させるので（`is_idle`）、`bestmove` を返していないプロセスを終了させる。テストなし
- E7、E8、E9、E10、E11、E12: 発生しない。探索のタスクは E12 を送った後に終了している
- E19: 何も実行しない。`gameover` を送らない。G0 の E12 は A4 に遷移した後に、同じ処理の中で終局にする
  - テスト: `with_an_engine` の `an_engine_that_ignores_stop_loses_and_gets_no_gameover`

## 状態（フロントエンド）

| ID  | 名前             | 条件式                          | 値を設定する箇所              |
| --- | ---------------- | ------------------------------- | ----------------------------- |
| F0  | 対局がない       | `session === null`              | `closeSession`                |
| F1  | 開始を待っている | `session.gameId === null`       | `start`                       |
| F2  | 対局中           | `session.over === null`         | `start`（`startGame` の成功） |
| F3  | 終局             | `session.over !== null`         | `applyEvent`（`over`）        |
| F4  | 開始に失敗       | `session.startFailure !== null` | `start`（`startGame` の失敗） |

- `session` は `sessionRef.current` である。F0 から F4 は、`toView` が返す `GameSessionView` の5種類（`idle`、`starting`、`live`、`over`、`failed`）に対応する。`toView` は、`startFailure`、`gameId`、`over` の順序で判定する。F1 は `startFailure` がない状態で、F2 は `startFailure` がなく `gameId` がある状態である
- F2 は裁定を待っているかどうか（`awaitingRuling`）と、裁定の失敗の理由（`rulingFailure`）を保持する。F3 はエンジンを終了したかどうか（`engineClosed`）と、終了の失敗の理由（`closeFailure`）を保持する
- 状態を変更する操作（`start`、`closeSession`）の動作と、開始を拒否する条件は、`docs/spec/features/game-play.md` の「「対局を始める」を押した後の動作」と「開始できなかった場合」に記載している。この表は Rust のイベントだけを扱う
- 対局の進行は、state ではなく `sessionRef` が保持する。続けて届いたイベントの処理が、レンダーを待たないで、前のイベントの結果を読み取るためである。画面に渡す値は、`toView` が作成して state に設定する

## イベント（フロントエンド）

| ID  | 名前               | 発生元                        |
| --- | ------------------ | ----------------------------- |
| E21 | `turnChanged`      | Rust（`TurnChanged`）         |
| E22 | `searchInfo`       | Rust（`SearchInfo`）          |
| E23 | `moveDecided`      | Rust（`MoveDecided`）         |
| E24 | `clockUpdated`     | Rust（`ClockUpdated`）        |
| E25 | `over`             | Rust（`Over`）                |
| E26 | 他の対局のイベント | Rust（`gameId` が一致しない） |

- イベントは Tauri のイベント `game-event` の1つのチャネルで届く（`GameEvent`）。E21 から E25 は、イベントの `gameId` が `session.gameId` と一致するイベントである。F1 では `session.gameId` がないので、一致するかどうかを、開始が成功するまで判定できない
- Rust が発行する箇所は、次のとおりである。E21 は対局の開始と、G1×E2 である。E22 は G0×E13 である。E23 は G0×E1 と G0×E7 である。E24 は G0×E20 である。E25 は G2 への遷移（`finish`）である
- `GameSessionProvider` は、マウントした時点でイベントをリッスンして（`listenToGameEvents`）、対局ごとにリッスンし直さない。リッスンを開始できなかった場合は、`start` が対局の開始を拒否する
- 4種類のイベントを確認した結果は、次のとおりである。条件が成立しなくなるイベントは、開始を待っている間の `closeSession` である（F1 から F0）。その後に `startGame` が成功した対局は、`closeGame` で終了する（「待っている間に手放した対局は、解決したら閉じる」）。値を変更しない再初期化は、対局のビューのアンマウントである。`GameSessionProvider` は `RuntimeProviders` に配置しているので、状態は変わらない（「本体が unmount されていても裁定は返る」）。処理の途中の利用者の操作は `closeSession` である。処理の失敗は `startGame` の失敗（F4）、裁定の拒否（F2×E23）、`closeGame` の失敗（F2×E25）である。イベントを受信できなかった場合の動作は、`docs/spec/features/game-play.md` の「実装していない動作」に記載している

## 遷移（フロントエンド）

テストは全部 `src/entities/game-session/__tests__/gameSessionRuling.test.tsx` にある。Tauri コマンドの呼び出しと、イベントをリッスンする関数を、テスト用の関数に置き換えている。

### F0（対局がない）

- E21、E22、E23、E24、E25: 発生しない。F0 には、イベントの `gameId` と一致する対局がない
- E26: 破棄する。開始を待っている間に `closeSession` を実行した対局のイベントは、この状態で届く。テストなし

### F1（開始を待っている）

- E21、E22、E24: `pendingEventsRef` に追加する。`startGame` が成功した後に、届いた順序で、F2 の動作で処理する。`startGame` が失敗した場合と、待っている間に `closeSession` を実行した場合は、破棄する。対局の開始の E21 は、Rust が `start_game` の値を返す前に発行するので、対局を開始するたびに、この状態で届く。テストなし
- E23、E25: E21 と同じ動作にする
  - テスト: 「溜めた出来事を届いた順に流し直す」「`gameId` が解決する前に届いた `over` を捨てない」「起動が失敗したら、溜めた出来事を次の対局へ持ち越さない」「手放した対局の断りは、次の対局の溜めを消さない」。1つ目は E23 のテストで、他は E25 のテストである。E23 を保持した後に、開始が失敗した場合を検査するテストはない
- E26: `pendingEventsRef` に追加する。`startGame` が成功した後に、`gameId` が一致しないので破棄する
  - テスト: 「溜めた中の別の対局の出来事は流し直しで捨てる」

### F2（対局中）

- E21: `toMove` と `clocks` を更新して、`awaitingRuling` を偽に、`rulingFailure` を `null` にする
  - テスト: 「対局中は、人が指す側と手番と時計と指し手を渡す」「手が決まってから手番が移るまでが裁定待ち」「手番が移ったら、裁定の断りは消える」
- E22: 候補手のうち `rank` が最小の候補手を、その側の `latestSearch` に保持する。候補手がない場合は、保持している値を変更しない。`view` は更新しない
  - テスト: 「読み筋の出来事は姿を変えない」「手には、その側に最後に届いた読みの最善の候補が付く」「候補の無い読みは、前の読みを消さない」
- E23: `usiMoves` と `decidedMoves` に指し手を追加して、`clocks` を更新して、`awaitingRuling` を真にする。`decidedMoves` に追加する項目には消費時間（`elapsedMs`）と、その側の `latestSearch` の候補手を格納して、その側の `latestSearch` を `null` にする。その後に、裁定を返す（`answerRuling`）。判定（`judge`）の結果が続行の場合は、開始局面からの全部の指し手を `continueGame` で送る（G1×E2）。終局の場合は `endGameByRule` を送る（G1×E3）。判定が例外を発生させた場合は、例外の文を `rulingFailure` に格納して、勝敗なしの終局として `endGameByRule` を送る。Rust が裁定を拒否した場合は、理由が `ALREADY_OVER` のときは何も実行しないで、他のときは理由を `rulingFailure` に格納する。再試行しない。F2 のままである
  - テスト: 「手が決まったら裁定を返す。渡すのは棋譜の開始局面からの全手」「2手目は1手目を含めて返す。写しがずれると Rust が断る」「終局と裁定されたら `endGameByRule` を返す」「判定が投げても裁定は返す」「裁定を返せなかったら黙らない」「もう終わっていたという断りは、故障として出さない」「`moveDecided` は時計を進め、指し手列の同一性を変える」「決まった手を、使った時間と一緒に決まった順に渡す。始める前の手は含めない」「手には、その側に最後に届いた読みの最善の候補が付く」「読みが届かないまま決まった手には付かない。前の手の読みを持ち越さない」
- E24: `clocks` だけを更新する
  - テスト: 「`clockUpdated` は時計だけを動かし、指し手列の同一性を変えない」
- E25: 対局の結果と時計を `over` に格納して、F3 に遷移する。`closeGame` を呼び出す（G2×E6）。成功した場合は `engineClosed` を真にして、失敗した場合は理由を `closeFailure` に格納する。再試行しない
  - テスト: 「終局は、結末と終局時の時計を渡す」「終局したら、押されなくてもエンジンを落とす」「エンジンを落とせなかったら、その理由を画面へ出す」「終局しても、決まった手と使った時間は残る」「終局しても、裁定を返せなかったことは残る」
- E26: 破棄する
  - テスト: 「別の対局のイベントは反映しない」

### F3（終局）

- E21、E22、E23、E24、E25: 発生しない。Rust は `Over` を発行した後に、同じ対局のイベントを発行しない（不変条件9）。`applyEvent` は `over` があるかどうかを検査しないので、届いた場合は F2 と同じ処理を実行する
- E26: 破棄する。テストなし

### F4（開始に失敗）

- E21、E22、E23、E24、E25: 発生しない。開始に失敗した対局は Rust に存在しない
- E26: `pendingEventsRef` に追加して、処理しない。`session.gameId` が `null` のためである。次の `start` と `closeSession` が破棄する。テストなし

## 不変条件

1. G0 の間に、指し手の探索（A1）を実行しているのは、手番の側のエンジンだけである。`spawn_search` は、A0 ではない対局者の探索を開始しないで、エラーのログを出力する。デバッグビルドでは `debug_assert!` で停止する。G1×E2 で、次の手番の対局者が A1 の場合は、警告のログを出力して、探索を停止してから `go` を送り直す（`handing_the_turn_covers_every_activity`）。A0 と同じ処理にすると、探索しているエンジンに `go` を送るためである
2. 1回の `go` に対して、指し手として採用する `bestmove` は1つ以下である。A3 の結果を採用しない（`a_move_from_a_stopped_search_is_not_taken`、`a_resign_from_a_stopped_search_does_not_end_the_game`）。手番ではない側の結果を採用しない（`a_bestmove_from_the_side_that_is_only_pondering_is_not_taken`）。破棄する `bestmove` を受け取れなかった場合は、次の `go` を送らないで終局にする（E12。`with_an_engine` の `an_engine_that_ignores_stop_loses_and_gets_no_gameover`）
3. G2 に遷移した場合は、A4 を除く全部のエンジンに `gameover` を送る。探索しているエンジンには `bestmove` を受け取った後に送る（`with_an_engine` の `an_idle_engine_gets_gameover_when_the_game_ends`、`ending_the_game_during_a_search_writes_gameover_after_the_stop`、`ending_the_game_during_a_search_that_ignores_stop_writes_no_gameover`）
4. 時計が動作するのは、G0 で、`turn_clock` が `Running` の場合だけである（`running_clock`）。テストは `no_clock_is_running_while_the_app_is_ruling`、`no_clock_is_running_after_the_game_is_over`、`the_clock_does_not_run_while_a_stopped_search_is_settling`、`the_side_to_move_carries_a_deadline` である
5. `close_game`（E6）を実行するまで、対局のエンジンのプロセスを終了させない。終局（G2）では終了させない。フロントエンドが `close_game` を呼び出さない場合は、アプリを終了するまでプロセスが残る。フロントエンドは終局のイベントを受信した時点で `close_game` を呼び出す（`src/entities/game-session/__tests__/gameSessionRuling.test.tsx` の「終局したら、押されなくてもエンジンを落とす」）
6. `Runner` の `moves` に書き込む箇所は `start`（`initial_moves`）と `accept_continue`（G1×E2）の2か所だけである。指し手を決定した時点（G1 への遷移）では追加しない（`a_decided_move_stops_the_game_until_the_app_rules_on_it`）
7. 対局を破棄した場合は、実行中のタスクも終了する。`Runner` の `Drop` が実行中の探索を取り消す（`dropping_the_runner_cancels_live_searches`）。`tick_loop` と、探索の結果を `Runner` に転送するタスクは、送信側を弱い参照（`WeakUnboundedSender`）で保持するので、対局を保持し続けない。弱い参照を使用していることを検査するテストは確認していない
8. `finish` は G2 で呼び出された場合に、何も実行しない。`Over` は1局に1回だけ発行する。最初の対局の結果を、後の終局が上書きしない（`finishing_twice_only_tells_the_app_once`）
9. Rust は `Over` を発行した後に、同じ対局のイベントを発行しない。G2 では E1 から E5 を拒否して、E13 を破棄して、`on_tick` は何も実行しない。フロントエンドの F3 はこの条件に依存している
10. 対局の結果の説明（`detail`）は、`finish` が `MAX_DETAIL_LEN` 文字までに切り詰める。`Phase` が保持する値と、`Over` で渡す値は同じである（`every_way_into_finish_trims_the_detail`、`a_long_detail_is_trimmed_instead_of_refused`）
11. `GameManager` は、対局を終了する処理が完了するまで、対局の ID を保持する。処理の間は ID を `sessions` から削除して `closing` に保持して、`list_games` はその ID を含める（`manager.rs` の `a_game_being_closed_is_not_reported_as_unknown`、`dropping_the_guard_clears_the_closing_mark`）。終了できなかった対局は `sessions` に戻す（`a_borrowed_game_is_refused_and_kept_in_the_ledger`）
12. 上限の時間の大小関係は、テストが式で検査する。`the_watchdogs_are_ordered` は、`SETTLE_TIMEOUT` と `CLOSE_IDLE_TIMEOUT` が、書き込みの上限（`WRITE_TIMEOUT`）と `SEARCH_STOP_GRACE` の合計より長いこと、`CLOSE_ABORT_TIMEOUT` が書き込みの上限の3回分より長いこと、`SEARCH_GRACE` が `SETTLE_TIMEOUT` より長いこと、`HARD_TURN_LIMIT` が `SEARCH_GRACE` より長いことを検査する。`src-tauri/tests/engine_timeouts.rs` は、アプリの終了の上限（`CLOSE_TIMEOUT`）と、対局の上限の関係を検査する

## 設計の判断

- Rust とフロントエンドの分担は `docs/spec/features/game-play.md` の「裁定と終局の判定」と「Rust とフロントエンドの分担」に記載している。Rust は合法手であるかどうかと、終局の条件を判定しない。指し手が決定すると G1 で停止して、フロントエンドの裁定を待つ。次の `go` を、裁定を受け取る前に送らない。判定（`judge`）は、`src/app/providers/gates/GameSessionRulingGate.tsx` が `GameSessionProvider` に渡す
- 指し手の列の基準はフロントエンドである。`Runner` の `moves` は `position` を作成するためのコピーで、G1×E2 が1手ごとに置き換える。G1×E2 では列の全体を検査する。末尾と手番の検査だけでは、次の誤りを検出できない。途中の局面から開始した対局で、対局を開始した後の指し手だけを受け取ると、末尾と手番の検査には合格して、コピーが短くなる。その結果、次の `position` は開始局面に、途中からの指し手を追加した別の局面になる（`a_ruling_must_carry_the_whole_move_list`）
- 手数の上限（`MAX_PLIES`）を超えた列だけは、拒否しないで終局にする。拒否すると、フロントエンドが返せる列は1つだけなので、同じ拒否を繰り返して、裁定が返らない場合の終局（E15）になるためである。上限の検査は他の検査の後に実行する。一致しない長い列を、内容を検査しないで終局にしないためである
- 指した側の先読みは、裁定が続行になった後に開始する。裁定の前に開始すると、合法ではない指し手の後の局面を、エンジンに探索させるためである
- 探索の状態は `Activity` だけで表現して、別のフラグを併用しない。併用すると、設定する箇所と読み取る箇所が分かれて、片方だけを確認する分岐が発生するためである
- 停止を待っている探索（A3）の結果は、指し手として採用しない。その `bestmove` は別の局面の指し手で、現在の局面では合法ではない場合がある。採用すると、エンジンが現在の局面で指していない指し手が原因で、対局が終局する。探索を再開する場合は、`go` を送る直前に時計を開始する。停止を待っていた時間（最大で `SEARCH_STOP_GRACE`）を、エンジンの消費時間にしないためである（`the_clock_does_not_run_while_a_stopped_search_is_settling`、`taking_a_ruling_stops_the_clock_until_the_search_starts`）
- 手番ではない側の `info` と、停止を待っている探索の `info` は、`Runner`（`on_search_info`）が破棄する。探索のタスクでは破棄しない。探索のタスクは開始した時点の値を保持して動作するので、`ponderhit` で指し手の探索になったことを判定できないためである。手番の進行の監視を `on_tick` で判定して、探索のタスクで判定しない理由も同じである
- エンジンの時間切れは、`enforce_engine_timeout` が真の場合だけ成立させる。既定の値は偽である。エンジンの時計が0になる原因は、多くの場合にアプリの側の遅延であるためである。人の時間切れは常に成立させる。フロントエンドが `enforce_engine_timeout` を送らないことと、今後の要件は、`docs/spec/features/game-play.md` の「エンジンの時間切れ」に記載している
- 手番の進行の監視のうち、`info` が届かない条件には、そのエンジンがその対局で `info` を1回以上返していること（`has_spoken`）を含める。判断した時点の調査では、USI の規格は `info` を必須にしていない。`info` を返さないエンジンを、`info` がないことを理由に終局にすると、正常に探索しているエンジンが、`SEARCH_GRACE` の時点で必ず負けになる。`info` を1回も返していないエンジンを検出するのは、`HARD_TURN_LIMIT` の条件だけである。`HARD_TURN_LIMIT` は、残りの持ち時間と秒読みの合計に加算する。固定の時間にすると、持ち時間が長い対局で、時計より先に上限に達するためである。2つの条件を人の対局者に適用しない。人は `info` を返さないので、適用すると、長く考えた人が負けになるためである
- `gameover` を送る経路は2つである。終局の時点で A0 の対局者には終局の処理（`finish`）の中で送る。探索していた対局者には、`bestmove` が届いて A0 になった時点で送る。判断した時点の調査では、探索しているエンジンに `gameover` を送ることは、USI の規格に違反する。E17 と E18 で終局にした場合も、探索しているエンジンには、`bestmove` が届くまで `gameover` を送らない
- `Over` は、`gameover` の書き込みより先に発行する。書き込みの後に発行すると、書き込みが完了するまでの間、フロントエンドの時計の表示が停止しないためである
- `stop` の書き込みが上限を超えた場合は、E10 にしないで E12 にする。E10 にすると、対局者が A0 になり、`stop` を受け取っていないエンジンに `gameover` を送るためである
- 対局を終了する処理（E6）は、対局の中断（上限は `CLOSE_ABORT_TIMEOUT`）、探索の停止の確認（上限は `CLOSE_IDLE_TIMEOUT`）、プロセスの待機の順序で実行する。停止を待たないでプロセスを終了させると、正常に停止するエンジンでも、エンジンが応答しないというログを出力するためである。2つの上限は別々に指定する。1つの上限を共有すると、中断に使用した時間だけ、停止を待つ時間が短くなるためである。他の Tauri コマンドが対局を処理している間は、対局の中断だけを実行して、対局を `GameManager` に戻す。対局を `GameManager` から削除すると、エンジンのプロセスを終了させる方法がなくなるためである。終了できなかった対局をフロントエンドがもう一度終了する動作は、`docs/spec/features/game-play.md` の「エンジンの起動と終了」に記載している
- アプリを終了する場合は、`src-tauri/src/lib.rs` が、`GameManager` の `close_all`（上限は `CLOSE_TIMEOUT`）の後に、全部のエンジンのプロセスを終了させる処理（`shutdown_all`。上限は `SWEEP_TIMEOUT`）を実行する。上限は2つに分ける。1つにすると、対局の終了で時間を全部使用した場合に、残りのプロセスを終了させる処理が実行されないためである。Tauri の `RunEvent` の `ExitRequested` と `Exit` の両方で実行して、2回目は実行しない。判断した時点の調査では、macOS の Dock の「終了」とログアウトでは、`Exit` だけが届く。`CLOSE_TIMEOUT` は、`CLOSE_ABORT_TIMEOUT` と `CLOSE_IDLE_TIMEOUT` の合計より短い（`src-tauri/tests/engine_timeouts.rs` の `the_close_budget_is_deliberately_short`）。探索の停止を確認する前に上限に達した対局のプロセスは、`shutdown_all` が終了させる
- この文書には上限の秒数を記載しない。定数の値を変更すると、文書と一致しなくなるためである。上限は定数の名前で記載する。`SEARCH_GRACE`、`HARD_TURN_LIMIT`、`RULING_TIMEOUT` の秒数は `docs/spec/features/game-play.md` の「対局の時計」と「裁定と終局の判定」に記載している。他の上限の秒数は定数の定義で確認する
- 裁定が返らない場合の終局の理由（`RulingTimeout`）は、利用者の中断（`Aborted`）とは別の値にする。区別は `CONTEXT.md` の「アプリの異常」に記載している
- 時計は残り時間ではなく、0になる時刻をフロントエンドに渡す。理由は `docs/spec/features/game-play.md` の「設計の判断」の「対局中の画面」に記載している。0になった後の時刻は現在の時刻に変更しないで、過去の時刻のまま渡す。変更すると、`ClockUpdated` を発行するたびに時刻が進み、表示が「0:00」と「0:01」の間で変動するためである（`clock.rs` の `an_exhausted_deadline_does_not_advance_when_the_view_is_rebuilt`、`a_deadline_past_the_byoyomi_does_not_advance_either`）
- `ClocksView` の `running` は G1 と G2 に加えて、G0 で時計が動作していない間（`TurnClock::Settling`）も `null` になる。フロントエンドは、`running` が `null` であることを、対局の停止として処理しない
- フロントエンドに渡す時刻は、表示だけに使用する実時間の時刻である。時間切れの判定と消費時間の計測には、単調増加の時計（`Instant`）を使用する。消費時間は `MoveDecided` の `elapsed_ms` で渡して、フロントエンドが記録先の棋譜に書き込む。対局を終了すると、Rust の時計は破棄される。中断した対局の残り時間を引き継ぐ方法がないことは、`docs/spec/features/game-play.md` の「実装していない動作」に記載している
- 手数の上限（`MAX_PLIES`）を指定するのは、`position` の行の長さを制限するためである。行が長いと、書き込みの上限の時間を超えて、エンジンに書き込めなくなる
- 終局した対局への操作の拒否（`ALREADY_OVER`）と、裁定を待っている間の操作の拒否（`PENDING_RULING`）は、別の文にする。裁定を待っている間に拒否された指し手は、裁定の後に、もう一度指せるためである

## 次に実施する作業

### テストを作成する

Rust のテストを作成するファイルは `src-tauri/src/engine/game/session.rs` である。エンジンのプロセスを起動するテストは、`with_an_engine` のモジュールに作成する。フロントエンドのテストを作成するファイルは `src/entities/game-session/__tests__/gameSessionRuling.test.tsx` である。

「テストなし」の組み合わせのテストは、次の15件である。

- G0×E9、A1×E9: 「g0_e9_a_win_declaration_from_a_live_search_ends_the_game_for_the_declarer」
- G0×E20、G1×E20: 「g0_e20_the_clock_is_published_while_thinking_and_not_while_ruling」
- G1×E5: 「g1_e5_abort_during_a_pending_ruling_finishes_without_a_winner」
- G1×E7、G1×E8、G1×E9、A2×E8、A2×E9: 「g1_e7_an_outcome_from_a_pondering_engine_is_not_taken_during_a_ruling」
- G1×E10: 「g1_e10_an_engine_that_fails_while_pondering_ends_the_game_during_a_ruling」
- G1×E13、G2×E13: 「g1_e13_info_is_dropped_when_no_side_is_to_move」
- G2×E8、G2×E9、G2×E10: 「g2_e8_an_outcome_after_the_game_ended_does_not_change_the_result」
- A3×E9: 「a3_e9_a_win_declaration_from_a_stopped_search_is_not_taken」
- A3×E10: 「a3_e10_a_stopped_search_that_fails_ends_the_game」
- A1×E6、A2×E6、A3×E6（`bestmove` が届く場合。`with_an_engine`）: 「a1_e6_closing_during_a_search_parks_the_engine_after_its_bestmove」
- A1×E6（`bestmove` が届かない場合。`with_an_engine`）: 「a1_e6_closing_shuts_down_every_engine_when_a_search_does_not_stop」
- A4×E6（`with_an_engine`）: 「a4_e6_an_unresponsive_engine_is_shut_down_when_the_game_is_closed」
- A2×E11、A2×E12、A2×E19（`with_an_engine`）: 「a2_e19_a_pondering_engine_is_stopped_and_gets_gameover_when_the_game_ends」
- F1×E21、F1×E22、F1×E24: 「F1×E21: 開始を待っている間に届いた手番、読み筋、時計のイベントを、開始の後に反映する」
- F0×E26、F3×E26、F4×E26: 「F0×E26: 保持している対局のイベントではないイベントは、状態を変更しない」

G1×E4 のテストは「決定する」の G1×E4 を決定した後に作成する。

一部の分岐にテストがない組み合わせのテストは、次の14件である。

- G0×E1（形式が正しくない指し手）: 「g0_e1_a_malformed_human_move_is_refused」
- G0×E1、G0×E7（`elapsed_ms`）: 「g0_e1_move_decided_carries_the_time_the_turn_took」
- G0×E7（形式が正しくない `bestmove`）: 「g0_e7_an_unusable_bestmove_ends_the_game_as_an_engine_failure」
- G0×E7、G0×E14（`enforce_engine_timeout` が真の場合）: 「g0_e14_an_engine_loses_on_time_when_the_app_asked_for_it」
- G0×E11（時計の開始）: 「g0_e11_the_clock_starts_when_the_restarted_search_begins」
- G0×E13（A3 の `info`）: 「g0_e13_info_from_a_stopping_search_is_dropped」
- G0×E18（`info` が届かない条件）: 「g0_e18_a_silent_engine_ends_the_game_on_the_tick」
- G1×E2（`TurnChanged` の発行）: 「g1_e2_continue_emits_turn_changed_for_the_next_side」
- A0×E2（`position` と `go`。`with_an_engine`）: 「a0_e2_the_engine_gets_position_and_go_after_the_ruling」
- A1×E8、A1×E10、A2×E10（A0 への遷移と、G1 の場合）: 「a1_e8_a_resigned_or_failed_search_leaves_the_engine_idle」
- A2×E2（`ponderhit` の書き込みの失敗）: 「a2_e2_a_failed_ponderhit_stops_and_restarts_the_search」
- A0×E19（`Over` と `gameover` の順序）: 「a0_e19_over_is_emitted_before_gameover_is_written」
- A3×E11（G2 で `gameover` を送ること。`with_an_engine`）: 「a3_e11_a_stopping_engine_gets_gameover_when_the_game_ends_first」
- E16（届いた場合の分岐）: 「e16_an_outcome_with_another_req_is_dropped」

次の部分は別のテストを作成しない。

- G0×E4 の、手番ではない側の人の投了: 「決定する」の G1×E4 を決定した後に作成する
- G0×E6、G1×E6、G2×E6 の、エンジンのプロセスがある対局の終了と、A0×E6 のプロセスを終了させる分岐: A1×E6 の2件のテストで検査する
- A2×E7 の、`kind` が `SearchKind::Ponder` の状態: G1×E7 のテストで検査する
- G2×E7、A1×E7、A3×E7、A3×E8 の、G2 で `gameover` を送ること: 取り消しと `bestmove` が同時に発生する順序を、テスト用のエンジンで再現できない。G2 で結果を受け取った後に `gameover` を送る処理は、A1×E11 のテストが検査している
- F1×E23 の、保持した後に開始が失敗した場合: 保持したイベントを破棄する処理は、E25 のテストが検査している

### 決定する

- G1×E4: 裁定を待っている間に `resign_game` を受け取った場合に、拒否するか、投了として終局にするかを決定する。現在は終局にする。この場合に、フロントエンドは決定した指し手を記録先の棋譜に追加した後に、特殊な手の `TORYO` を追加する（`src/features/game-record/lib/recordEnding.ts`）。投了したのは指した側なので、棋譜では、相手の手番の位置に投了が記録される。画面は、裁定を待っている間は投了を押せない。この組み合わせが発生するのは、人が指してから、フロントエンドが E23 を受信するまでの間に、投了を押した場合だけである。同じ決定に、G0 で、手番ではない側の人の投了を受け取った場合（G0×E4）を含める。推奨する選択肢の記録はない
- `EngineFailure` の原因を、`GameOverReason` の値で区別するかどうかを決定する。`EngineFailure` で終局にする箇所は5つである。E10、E12、G0×E7 の形式が正しくない `bestmove`、手番の進行の監視（E17 と E18）、A4 の対局者が次の手番になる場合の分岐（A4×E2）である。現在は、原因の違いは `detail` の文だけにある。推奨する選択肢の記録はない

### 画面で動作確認する

- E6（アプリの終了）: 対局中に、ウィンドウを閉じる操作と、macOS の Dock の「終了」で、アプリを終了する。期待する結果はどちらの操作でも、エンジンのプロセスが残らないことである。アプリの終了の処理（`src-tauri/src/lib.rs`）を実行するテストはない
- A1×E19、A1×E11、A1×E6（Windows）: Windows で、エンジンの手番の間に対局を中断して、次の対局を開始する。期待する結果は終局を表示して、次の対局を開始できることである。エンジンのプロセスを起動するテストは unix だけで実行されるので、Windows でのこの動作を、テストが検査していない
