# 状態遷移表: 局面検索の索引

対象は、`src-tauri/src/search/store/index_store.rs` の `IndexStore` と、`src-tauri/src/search/` の `commands.rs`、`build.rs`、`project_manager.rs`、`announce.rs`、`query_service.rs`、`cache/`、`read/`、`src-tauri/src/workspace/watch.rs` である。状態は、`IndexSnapshot` の `state`（型は `IndexState`）が保持する。

局面検索のモーダルの状態は、`docs/state-transitions/position-search-view.md` に記載している。画面の表示は、`docs/spec/screens/position-search.md` の「ステータスバー」「一覧に表示する文」「エラーの表示」「実装していない動作」と、`docs/spec/screens/settings.md` の、状態の節に記載している。この文書には、Rust の索引の状態と、画面に発行するイベントを記載する。

確認する動作: 索引が最新ではない場合、棋譜を読み取れなかった場合、ディスクのキャッシュが破損していた場合に、検索が、最新ではない結果を、最新の結果として返さないか。

## 要約

- 組み合わせは65個である。「テストなし」のセルは23個、「仕様なし」のセルは1個である
- `open_project`、`build_full_index_task`、`run_rescan_diff_apply`、検索（`query_service.rs`）を呼び出すテストは、1つもない。テストが検査するのは、この3つの関数が呼び出す関数（状態を設定する関数、発行する内容を作成する関数、キャッシュの読み書き、棋譜の読み取り）だけである
- 影響が最も大きい組み合わせは R×open（復元の実行中に、もう一度開く）である。前の `open` の復元は、完了した時点で、索引を置き換える。前のワークスペースの索引が、現在のワークスペースの索引として残る可能性がある（コードを読んで判断した。実行して確認していない）
- 次に実施する作業は、作成するテストが6件、決定する事項が5件、画面で動作確認する事項が2件である

## 状態

| ID  | 名前       | 条件式                  | 値を設定する箇所                 |
| --- | ---------- | ----------------------- | -------------------------------- |
| E   | 索引がない | `IndexState::Empty`     | `IndexSnapshot` の初期値         |
| R   | 復元中     | `IndexState::Restoring` | `restart`                        |
| B   | 構築中     | `IndexState::Building`  | `restart`                        |
| U   | 更新中     | `IndexState::Updating`  | `install_restored`、`with_state` |
| Y   | 準備完了   | `IndexState::Ready`     | `with_state`                     |

- E は、アプリを起動してから、最初の `open` までの状態である。`open` の後には、E に戻らない
- R と B は、索引の内容を破棄した状態である。`restart` が、空のファイルの表と、空のバケットで、索引を作成し直す。R の間の検索は、必ず0件になる。B の間の検索は、その時点までに構築が書き込んだ棋譜だけが対象になる（構築は、64個の棋譜ごとに書き込む）
- U は、内容を破棄しない。復元した索引、または差分を適用する前の索引で検索できる
- `restart` が受け取る状態は、`Restart`（`Restoring` と `Building`）だけである。`IndexState` を受け取ると、索引を空にして `Ready` を設定するコードを記述できて、空の索引の0件を、最新の結果として返せるためである
  - テスト: `src-tauri/src/search/store/snapshot.rs` の `restarting_starts_from_an_empty_index`
- 検索が判定するのは、`stale`（状態が Y ではないこと）だけである。`stale` は「結果が最新ではない可能性がある」という意味で、「索引が空である」という意味ではない。E、R、B、U は、`stale` では区別できない。画面は、状態の種類を、状態のイベント（`EVT_INDEX_STATE`）から取得する
- 索引は、状態の他に `epoch` を保持する。`restart` と `install_restored` が、`epoch` を増やす。`update_if_epoch` と `snapshot_if_epoch` は、`epoch` が一致する場合だけ、書き込みと読み取りを実行する
  - テスト: `src-tauri/src/search/store/index_store.rs` の `every_restart_starts_a_new_epoch`、`an_ordinary_update_keeps_the_epoch`
- `ProjectManager` は、索引の他に、走査の結果（ファイルごとの大きさと更新時刻）、パスとファイルの ID の対応、`epoch` を保持する。差分の取り込みは、この走査の結果と、新しい走査の結果を比較する
- `IndexSnapshot` のフィールドは `pub` なので、`restart` を使用しないで、空の索引を `Ready` にするコードは記述できる。型が防止するのは、`restart` を使用する場合だけである

## イベント

| ID          | 名前                               | 発生元                  |
| ----------- | ---------------------------------- | ----------------------- |
| open        | ワークスペースを開く               | `open_project`          |
| restore-ok  | キャッシュからの復元が成功する     | `try_restore`           |
| restore-ng  | キャッシュからの復元が失敗する     | `try_restore`           |
| build-done  | 全件の構築が完了する               | `build_full_index_task` |
| build-fail  | 全件の構築の前の走査が失敗する     | `scan_kifu_files`       |
| open-rescan | 復元の後の差分の取り込みが終了する | `open_project`          |
| fs-event    | 監視が、変更されたパスを通知する   | `WorkspaceWatch`        |
| diff-empty  | 走査の結果に差分がない             | `run_rescan_diff_apply` |
| diff-dirty  | 走査の結果に差分がある             | `run_rescan_diff_apply` |
| scan-fail   | 差分の取り込みの走査が失敗する     | `run_rescan_diff_apply` |
| apply-done  | 差分の適用が完了する               | `run_rescan_diff_apply` |
| search      | 検索する                           | `search_position`       |
| cancel      | 検索を中止する                     | `cancel_search`         |

- open は、フロントエンドが、ワークスペースのパスが決定した時点と、変更された時点で呼び出す。`open_project` には、現在の状態を判定する分岐がない。最初に、ワークスペースの監視を開始する。監視を開始できなくても、処理を続ける
- restore-ok と restore-ng は、open の中で実行する復元の結果である。復元は、ブロッキングのスレッドで実行する。復元のスレッドが異常終了した場合も、restore-ng として処理する
- restore-ng の原因は、キャッシュがない、バージョンが異なる（`CACHE_VERSION`）、別のワークスペースのキャッシュである、索引のキャッシュではない、圧縮を展開できない、内容の検査が不合格である、のどれかである。どの原因も、利用者に表示しない。内容の検査は「キャッシュの検査」に記載する
- open-rescan は、復元が成功した場合に、必ず1回発生する。差分の取り込みの結果（diff-empty、diff-dirty と apply-done、scan-fail のどれか）の後に発生する
- fs-event は、変更が800ミリ秒の間発生しなくなった後に発生する（`QUIET`）。変更が続いている場合も、最初の変更から3秒で発生する（`MAX_WAIT`）。索引が変更されたパスを受け取るのは、パスを受け取るチャネルを登録した後だけである。登録するのは、復元が成功した直後と、全件の構築の完了の後である。監視が動作していない間は、ファイルツリーを取得するたびに、ワークスペースのルートを通知する（`on_tree_returned`）
  - テスト: `src-tauri/src/workspace/watch.rs` の `changes_are_delivered_once_after_the_quiet_wait`、`steady_changes_are_delivered_within_the_max_wait`、`the_index_rereads_the_whole_root_whenever_the_tree_is_returned_unwatched`
- diff-empty、diff-dirty、scan-fail は、差分の取り込み（`run_rescan_diff_apply`）の走査の結果である。差分の取り込みは、同時に1つだけ実行する（`one_at_a_time`）。監視が通知したパスの全部が、走査の結果にある棋譜の書き換えの場合は、その棋譜だけを確認し直して、全件を走査しない（`rescan_only`）。復元または全件の構築の後の、1回目の差分の取り込みは、必ず全件を走査する
  - テスト: `src-tauri/src/search/project_manager.rs` の `rechecking_a_rewritten_kifu_matches_a_full_rescan`、`anything_but_a_rewrite_falls_back_to_a_full_rescan`
- scan-fail は、この文書で追加した ID である
- 条件が成立しなくなるイベントは、Y の diff-dirty（索引が最新ではなくなる）である。値を変更しない再初期化は、同じワークスペースの open である（索引を破棄して、復元し直す）。処理の途中の操作は、R、B、U の open である。処理の失敗は、restore-ng、build-fail、scan-fail である
- 差分の取り込みの間に届いた fs-event は、次の1回の取り込みにまとめて処理する

## 遷移

Rust のテストは、関数の名前で示す。ファイルの名前を記載していないテストは、`src-tauri/src/search/announce.rs` にある。

### 全部の状態

- search: 状態を変更しない。検索を開始した時点の索引で検索して、`stale`（状態が Y ではない場合に真）を、検索の開始のイベントで発行する。テストなし
- cancel: 状態を変更しない。要求の ID に対応する検索を中止する。テストなし

### E（索引がない）

- open: R に遷移する。ワークスペースの監視を開始して、索引を空にして、画面に `Restoring` を発行する。復元を開始する
  - テスト: `restoring_claims_no_files`、`src-tauri/src/search/store/snapshot.rs` の `restarting_starts_from_an_empty_index`。`open_project` を呼び出すテストはない
- restore-ok、restore-ng、build-done、build-fail、open-rescan、fs-event、diff-empty、diff-dirty、scan-fail、apply-done: 発生しない。復元、構築、差分の取り込みは、open が開始する

### R（復元中）

- open: 仕様なし。R のまま、`epoch` を増やして、復元を開始し直す。前の open の復元は、中断しない。前の復元は、完了した時点で、`epoch` を照合しないで、索引を置き換える（成功した場合は U、失敗した場合は B）。前の復元が、新しい復元より後に完了した場合は、前のワークスペースの索引が残る
- restore-ok: U に遷移する。復元した索引を配置して、走査の結果を `ProjectManager` に保存する。画面に `Updating` を発行する。変更されたパスを受け取るチャネルを登録して、差分の取り込みを開始する。`Ready` にしない理由は、キャッシュを書き込んだ後に変更された棋譜を、まだ取り込んでいないためである
  - テスト: `src-tauri/src/search/store/index_store.rs` の `an_installed_restore_says_it_is_still_updating`、`a_restored_index_is_still_updating`。`open_project` を呼び出すテストはない
- restore-ng: B に遷移する。索引を空にして、ワークスペースを走査する。走査が成功した場合は、画面に `Building` を発行して、全件の構築を開始する
  - テスト: `src-tauri/src/search/cache/format.rs` の `restoring_without_a_checkpoint_fails`、`an_index_written_by_an_older_version_cannot_be_read`、`an_index_built_for_another_project_cannot_be_read`。復元が失敗することだけを検査する。B に遷移することを検査するテストはない
- build-done、build-fail: 発生しない。構築は、B で開始する
- open-rescan、fs-event、diff-empty、diff-dirty、scan-fail、apply-done: 発生しない。差分の取り込みは、U と Y で実行する。前の open が開始した処理は、「実行中に開き直した場合」に記載する

### B（構築中）

- open: R に遷移する。索引を空にして、復元を開始する。実行中の構築は、中断しない。構築の次の書き込みは、`epoch` が一致しないので拒否されて、構築は終了する
  - テスト: `src-tauri/src/search/store/index_store.rs` の `a_write_from_an_older_epoch_is_refused`、`restarting_the_store_throws_the_current_index_away`、`src-tauri/src/search/project_manager.rs` の `a_build_from_a_previous_project_does_not_take_the_ledger_back`。`open_project` を呼び出すテストはない
- restore-ok、restore-ng: 発生しない。復元は、R で完了する
- build-done: Y に遷移する。画面に `Ready` を発行する。キャッシュを書き込む。走査の結果を `ProjectManager` に保存して、変更されたパスを受け取るチャネルを登録する。発行する内容は `a_full_build_carries_the_unreadable_flag` と `a_clean_full_build_raises_no_flag` が検査する。Y に遷移することは、テストなし
- build-fail: B のままである。画面には `Empty` と、走査の失敗のフラグ（`scan_failed`）を発行する。`open_project` は、エラーを返す。`Ready` にしない理由は、空の索引の0件を、最新の結果として返さないためである。発行する内容は `a_failed_build_is_empty_and_never_ready` が検査する。索引の状態が B のままであることは、テストなし
- open-rescan: 発生しない。復元が成功した場合だけ発生する
- fs-event: 状態を変更しない。索引は、変更されたパスを受け取らない。パスを受け取るチャネルを、構築の完了の後に登録するためである。「全件の構築の間の変更」に記載する。テストなし
- diff-empty、diff-dirty、scan-fail、apply-done: 発生しない。差分の取り込みは、U と Y で実行する

### U（更新中）

- open: R に遷移する。索引を空にして、復元を開始する。実行中の差分の取り込みは、中断しない。取り込みの次の書き込みは拒否されて、取り込みは、画面に何も発行しないで終了する
  - テスト: `a_superseded_rescan_says_nothing`、`src-tauri/src/search/store/index_store.rs` の `a_write_from_an_older_epoch_is_refused`。`open_project` と `run_rescan_diff_apply` を呼び出すテストはない
- restore-ok、restore-ng、build-done、build-fail: 発生しない
- open-rescan: Y に遷移する。差分が0件の場合も、走査が失敗した場合も、遷移する。画面に `Ready` を発行する。走査が失敗した場合は、走査の失敗のフラグを付ける。発行する内容は `a_clean_rescan_raises_no_flag` と `a_failed_scan_stays_ready_but_flags_that_nothing_was_applied` が検査する。Y に遷移することは、テストなし
- fs-event: 状態を変更しない。実行中の差分の取り込みが終了した後に、次の差分の取り込みを開始する。テストなし
- diff-empty: U のままである。走査の結果だけを更新する。復元の後の取り込みでは、続けて open-rescan が発生して、Y に遷移する。fs-event で開始した取り込みでは、U のまま、画面に `Ready` を発行する。発生するのは、復元の後の取り込みより先に実行された場合だけである。コードの読み取りで確認していて、再現していない。テストなし
- diff-dirty: U のままである。削除された棋譜の出現を無効にして、変更された棋譜と、追加された棋譜を読み取る。画面に `Updating` と、差分の件数を発行する。発行する内容は `updating_does_not_swap_total_and_dirty` と `updating_keeps_showing_what_the_index_already_has` が検査する。索引への書き込みは、テストなし
- scan-fail: U のままである。警告のイベント（`EVT_INDEX_WARN`）を1件発行する。復元の後の取り込みでは、続けて open-rescan が発生して、Y に遷移する。fs-event で開始した取り込みでは、diff-empty と同じく、U のまま、画面に `Ready` を発行する。テストなし
- apply-done: Y に遷移する。走査の結果を `ProjectManager` に保存して、キャッシュの書き込みを予約する。fs-event で開始した取り込みでは、画面に `Ready` を発行する。発行する内容は `unreadable_places_survive_into_the_state` が検査する。Y に遷移することは、テストなし

### Y（準備完了）

- open: R に遷移する。索引を空にして、復元を開始する
  - テスト: `src-tauri/src/search/store/index_store.rs` の `restarting_the_store_throws_the_current_index_away`。`open_project` を呼び出すテストはない
- restore-ok、restore-ng、build-done、build-fail、apply-done: 発生しない
- open-rescan: Y のままである。復元の後の取り込みで、差分を適用した場合（apply-done の後）に発生する。画面に `Ready` を発行する。テストなし
- fs-event: 状態を変更しない。差分の取り込みを開始する
  - テスト: `src-tauri/src/search/project_manager.rs` の `rechecking_a_rewritten_kifu_matches_a_full_rescan`、`anything_but_a_rewrite_falls_back_to_a_full_rescan`。走査する範囲の決定だけを検査する
- diff-empty: Y のままである。走査の結果だけを更新する。画面に `Ready` を発行する。発行する内容は `a_clean_rescan_raises_no_flag` が検査する。状態を変更しないことは、テストなし
- diff-dirty: U に遷移する。テストなし
- scan-fail: Y のままである。警告のイベントを1件発行して、画面に `Ready` と、走査の失敗のフラグを発行する。索引は、最後に走査できた時点の内容である。発行する内容は `a_failed_scan_stays_ready_but_flags_that_nothing_was_applied` が検査する。状態を変更しないことは、テストなし

## 実行中に開き直した場合

- 全件の構築と、差分の取り込みは、open で中断しない。索引への書き込みは `update_if_epoch`、発行は `snapshot_if_epoch`、走査の結果の保存は `ProjectManager` の `epoch` が、古い `epoch` の処理を拒否する
- 開き直した後に完了した構築は、走査の結果を保存できない（`install_after_full_build` が `false` を返す）ので、変更されたパスを受け取るチャネルも登録しない
- 差分の取り込みの結果（`RescanOutcome`）が `Superseded` の場合は、`announce_state` が、何も発行しない。`snapshot_if_epoch` の照合とは別に判定する。開き直しを検出した時点では、照合が成功する場合があるためである
- 前のワークスペースの fs-event は、2回目の open で届かなくなる。監視を開始し直すと、変更されたパスを受け取るチャネルを解除するためである
- 復元の完了だけは、`epoch` を照合しない。`install_restored` と、復元が失敗した後の `restart` は、新しい `epoch` を取得して、索引を置き換える（R×open）
- 画面は、イベントの登録が完了した後に `open_project` を呼び出す。先に呼び出すと、最初の `Restoring` を受け取れないためである。登録に失敗した場合も呼び出す
- 差分の取り込みは、`epoch` を、索引ではなく、`ProjectManager` が走査の結果と一緒に保持する値から取得する。索引から取得すると、索引が新しいワークスペースのもので、走査の結果が前のワークスペースのものである間も照合が成功して、前のワークスペースの `FileId` で、新しい索引の棋譜を削除済みにするためである

## 走査の失敗

- 全件の構築の前の走査の失敗（build-fail）と、差分の取り込みの走査の失敗（scan-fail）は、発行する状態が逆である。build-fail は `Empty`、scan-fail は `Ready` である。残っている索引があるかどうかが、逆であるためである
- scan-fail で `Ready` にする理由は、索引が、最後に走査できた時点の内容で正常であり、差分を適用していないだけであるためである。`Ready` にしないと、U が最後の状態になり、検索は `stale` のまま、設定の画面の表示は処理中のままになる。利用者が走査をやり直す操作はない
- 警告の文も、2つの場合で分ける（`IndexSurvival`）。scan-fail は、索引が最後に走査できた時点のままであることを示す（`Kept`）。build-fail は、索引を破棄した後なので、同じ文にしない（`Gone`）
  - テスト: `a_thrown_away_index_is_not_described_as_intact`
- `run_rescan_diff_apply` は、`ProjectManager` にワークスペースのパスがない場合に、何も発行しないで `Superseded` を返す
- 全件を走査しない差分の取り込みは、読み取れない場所があるかどうかを確認しないので、前の全件の走査の結果（`partially_unreadable`）を引き継ぐ
- 走査が完了しても、一部の場所を読み取れない場合がある。その場所の下の棋譜は、前の走査の結果を引き継いで、索引に残す。場所が分からない失敗がある場合は、その回の差分の削除を適用しない

## 状態の発行

- 画面に状態を発行する関数は、`src-tauri/src/search/announce.rs` の2つだけである。完了を発行する `announce_state` と、進行を発行する `announce_progress` である。呼び出す側がペイロードを作成すると、フラグを保持していない側が、フラグなしのペイロードで、画面の表示を上書きするためである
  - テスト: `src-tauri/tests/source_checks/state_is_announced_once.rs` の `no_caller_emits_the_index_state_itself`、`no_caller_builds_the_payload_itself`
- 利用者に表示する文（走査の失敗、読み取れない場所、構築の失敗）も、同じファイルが作成する
  - テスト: `no_user_message_carries_internal_words`
- 画面の2つの数値は、ファイルの表から取得する。「対象ファイル」は、削除済みを除いた全部の棋譜の数（`live_len`）である。「索引済み」は、`indexed` が真の棋譜の数（`indexed_len`）である。2つの差が、検索の結果に含まれない棋譜の数になるのは、Y の場合だけである
  - テスト: `files_that_could_not_be_indexed_are_not_counted_as_indexed`、`src-tauri/src/search/store/file_table.rs` の `a_file_that_could_not_be_indexed_is_live_but_not_indexed`
- 進行のイベントは、全件の構築と差分の取り込みの両方で、100ミリ秒以上の間隔を空けて発行する（`EMIT_INTERVAL`）。棋譜ごとに発行すると、イベントの送信がワーカースレッドを占有するためである
- 読み取れなかった場所の警告の文は、対象をフォルダと断定しない。属性を取得できなかったファイルも、場所として記録するためである
- 構築の間の「索引済み」は、ファイルの表ではなく、構築の処理が数えた値である。索引への書き込みは、64個の棋譜ごとに実行するためである
- 差分の進行のイベントは、削除を適用した後に発行する。先に発行すると、「索引済み」が「対象ファイル」より大きくなるためである

## 全件の構築の間の変更

- 全件の構築（B）の間に変更された棋譜は、次の fs-event まで、索引に反映されない。構築が保存する走査の結果は、構築の前に走査した時点のものである。変更されたパスを受け取るチャネルを登録した後に、棋譜が変更されない場合は、その棋譜は、古い内容のまま残る
- ファイルツリーへのイベントは、索引の準備を待たないので、構築の間も届く
- 復元の後は、差分の取り込みを必ず1回実行する（open-rescan）ので、この状態にならない

## 読み取れなかった棋譜

棋譜の読み取りの結果は4つである。4つの全部で、ファイルを索引に登録する。登録しないと、ファイルの世代（`gen`）が増えないで、前の世代の出現が、索引に残るためである。

| 読み取りの結果             | 警告 | 局面       | `indexed` |
| -------------------------- | ---- | ---------- | --------- |
| 読み取れた（`Indexable`）  | なし | 追加する   | 真        |
| 失敗した（`ParseFailed`）  | あり | 追加しない | 偽        |
| 内容がある、局面がない棋譜 | なし | 追加しない | 真        |
| 内容がないファイル         | なし | 追加しない | 偽        |

- 3行目と4行目は `NothingToIndex` で、`looks_intentional` が真の場合と、偽の場合である。`looks_intentional` は、ファイルの内容が、空白、BOM、NUL だけではない場合に真になる（`is_blank`）
  - テスト: `src-tauri/src/search/read/kifu_reader.rs` の `an_empty_file_is_rejected_but_a_moveless_kifu_is_not`、`src-tauri/src/search/index/file_build.rs` の `a_genuinely_empty_kifu_is_not_a_failure`、`a_zero_byte_file_is_not_a_genuinely_empty_kifu`、`a_file_with_only_whitespace_or_a_bom_is_not_a_genuinely_empty_kifu`
- `indexed` は、「局面を追加したかどうか」ではない。3行目の棋譜は、局面を追加しないが、真である。このアプリが新しく作成した棋譜がこの形式で、内容がないことが正しい状態である。失敗として数えると、棋譜を1つ作成するたびに、設定の画面の表示が警告になる
- 1行目の `indexed` は、追加した局面が1つ以上ある場合に真になる
- 索引に追加する局面があるかどうかは、`says_nothing` だけが判定する。条件を他の場所に記述すると、2つの条件の差が、索引に追加されない局面になるためである。指し手が1つもなく、見出しも、コメントもなく、開始局面が、平手の局面、または駒が1枚もない局面である記録を、追加する局面がないと判定する。駒が1枚もない局面になるのは、盤面の文がない CSA である。投了などの、指し手ではない手は、指し手として数えない
- 読み取れた棋譜が、最後まで読み取れているとは限らない。読み取りのライブラリ（oxshogi）は、どの種類の行でもない行を読み飛ばす。読み飛ばした行があり、追加する局面がない記録は、読み取りの失敗にする（`recognised`）。判断した時点の記録では、oxshogi は、指し手として読み取れたが指せない手がある棋譜を、読み取りの失敗にする。oxshogi の処理は、この文書の作成では確認していない
- CSA の棋譜は、終局の文（`%` で開始する行）より後の行で読み取りが失敗した場合に、その行の前までを読み取り直す（`read_up_to_the_first_error_after_the_end`）
- 手番の文の後に空白がある CSA、`PI` の文の後に空白がある CSA、盤面の行の形式が異なる CSA は、索引で読み取りの失敗にする（`viewer_refuses`）。検査するのは、最初の手番の文までである。この規則は、画面が以前に使用していた tsshogi の `importCSA` の規則である。現在の画面は oxshogi で棋譜を読み取る（`src/entities/kifu/api/parse.ts`）。oxshogi がこの形式の行を読み取れるかどうかは、この文書の作成では確認していない。判断した時点の記録では、UTF-16 の CSA は、この検査の対象にならない
- 読み取り直すかどうかは、走査の結果の、大きさと更新時刻の比較だけで決定する。ファイルの表は使用しない
- 読み取れなかった理由の警告は、全件の構築でも、差分の取り込みでも、棋譜ごとに1件ずつ、警告のイベントで発行する
- 8MiB を超えるファイルは、読み取らないで失敗にする（`SIZE_LIMIT`）。デコードした内容を文字コードごとに保持するので、棋譜ではない大きいファイルが、メモリを大量に使用するためである。上限は、判断した時点に収集していた609件の棋譜の最大の大きさ（669KB）の、約12倍である
- 追加する局面がない棋譜の、開始局面を追加しない理由は、平手の開始局面の検索で、内容がない棋譜の全部がヒットするためである
- 指し手ではない手を、指し手として数えない理由は、棋譜ではない文の行を、oxshogi が、名前だけの特殊な手として読み取る場合があるためである。判断した時点の記録で、この文書の作成では確認していない

## 指せない手がある棋譜

- 読み取れた棋譜でも、索引を構築する処理が指せない手を検出すると、警告を追加して、その変化の処理を終了する。終了するのは、その変化だけである。指せない手と、それより前の手に付いた変化は、処理する。指せない手より後の手に付いた変化は、処理しない
  - テスト: `src-tauri/src/search/index/index_builder.rs` の `an_unplayable_move_in_a_variation_leaves_the_mainline_indexed`、`the_warning_names_the_move_the_builder_stopped_at`
- 警告は、終了した変化を示す。その先の、追加されなかった変化の数は示さない
- 指せない手と判定するのは、移動元に手番の駒がない手、自分の駒または玉を取る手、成れない駒が成る手、持ち駒にない駒を打つ手、駒がある升に打つ手である。王手を放置する手と二歩は、反則の手であるが、適用して索引に追加する

## キャッシュ

- キャッシュは、OS のキャッシュのフォルダの `obs-shogi/index/` に、ワークスペースごとの名前（パスのハッシュの、16進の64文字）で保存する。アプリの外で変更される可能性があるので、索引の外部の入力として扱う
- キャッシュを書き込むのは、2か所である。全件の構築の直後と、差分を索引に書き込んでから、10秒の間、次の書き込みがない場合である。前の書き込みから、5分は空ける（`CHECKPOINT_PACE`）。監視にチャネルを登録できなかった場合も、復元の後の取り込みが索引に書き込んだ差分は、キャッシュに書き込む。差分を書き込まなかった場合は、書き込まない。書き込まないでアプリを終了すると、次の起動の差分の取り込みが、その分を読み取り直す
  - テスト: `src-tauri/src/search/project_manager.rs` の `checkpoints_wait_for_quiet_and_keep_their_distance`、`a_new_notice_restarts_the_quiet_wait`、`a_checkpoint_waits_for_the_rescan_in_progress`、`a_checkpoint_is_not_taken_when_the_ledger_and_the_index_differ`
- キャッシュのファイルは3つである。`<名前>.blob` は本体である。`<名前>.bak` は、保存の途中だけ存在する（本体の名前を変更して退避する。作業中のファイルを本体の名前に変更した後に、削除する）。`<名前>.tmp` は、書き込みの途中だけ存在する
- `.bak` を読み取るのは、本体の読み取りが失敗した場合だけである。内容の検査が不合格の場合は、`.bak` を読み取らないで、restore-ng になる。保存の途中で異常終了して `.bak` が残り、本体がない場合は、1つ前のキャッシュを、通知なしで復元する（U に遷移する）。差分の取り込みは、大きさと更新時刻が変わった棋譜だけを読み取り直すので、変更していない棋譜は、1つ前のキャッシュの内容のまま残る
  - テスト: `src-tauri/src/storage/disk.rs` の `a_missing_blob_falls_back_to_the_previous_one`、`saving_again_leaves_no_fallback_behind`、`a_blob_that_cannot_be_read_is_not_reported_as_missing`
- 間隔を空ける理由は、書き込みのたびに索引の全体を保存するためである。1万局の測定では、1回の書き込みは0.1秒、24MB である（この文書の作成では、測定し直していない）
- `CACHE_VERSION` を増やすのは、バイト列の形式、棋譜を読み取るクレート、棋譜から局面を取得する規則、棋譜のパスの表記のどれかを変更した場合である。増やさないと、変更していない棋譜が、前の規則で取得した局面のまま残る
- 利用者に配布したバージョンの `CACHE_VERSION` の値を、別の形式に使用しない。変更を取り消した後に、同じ変更を再び適用する場合は、配布した値より大きい値にする。同じ値を使用すると、前の形式で保存したキャッシュを、別の形式として読み取るためである
- キャッシュの先頭の `MAGIC` に含まれる `v01` は変更しない。バージョンは `CACHE_VERSION` だけで表す
- 保存の最後に `.bak` を削除できない場合も、保存は成功である。次の読み取りは本体のファイルを使用する
- `Codec` の `decode` は、バイト列の所有権を受け取る。圧縮を展開した後に、元のバイト列のメモリを解放するためである
- 圧縮のレベルは1である。起動のたびに展開するので、大きさより速さを優先する
- 展開後の大きさとして記録された値が、圧縮後の大きさの16倍を超える場合は、その値でメモリを確保しない。破損したキャッシュが大きいメモリを確保しないようにするためである
- キャッシュの書き込みは、同時に1つだけ実行する（`src-tauri/src/search/cache/format.rs` の `CHECKPOINT_WRITER`）。`<名前>.tmp` の名前がワークスペースごとに1つなので、同時に実行すると、書き込みの途中の内容を上書きするためである

## キャッシュの検査

キャッシュは、チェックサムなしで圧縮する。ビットが変化したキャッシュは、展開に成功する場合がある。展開に成功したキャッシュは、`decode_all` が検査する。検査が判定するのは、値が範囲の中にあるかどうかである。範囲の中の別の値に変化した場合は、検査に合格する。

- ファイルの ID が、ファイルの表の範囲の外である場合と、長さが、残りのバイト数より大きい場合は、不合格である
  - テスト: `src-tauri/src/search/cache/format.rs` の `a_file_id_from_a_corrupt_cache_cannot_decide_how_much_to_allocate`、`a_corrupt_length_cannot_decide_how_much_to_allocate`
- 局面のキーが、保存されているバケットと一致しない場合と、バケットの中の順序が不正な場合は、不合格である
  - テスト: `src-tauri/src/search/cache/format.rs` の `a_bucket_that_is_out_of_order_or_in_the_wrong_place_is_neither_written_nor_read`
- ノードの ID と、分岐の範囲が、表の外である場合は、不合格である。出現があるのに、ノードの表がないファイルも、不合格である
  - テスト: `src-tauri/src/search/cache/format.rs` の `a_node_id_outside_the_table_is_refused`、`a_fork_range_outside_the_table_is_refused`、`occurrences_without_a_node_table_are_neither_written_nor_read`
- ノードの表のファイルの ID は、順序で検査する。前の値以下の値は、不合格である。前の値より後の値に変化した場合は、元の ID のファイルに出現があれば、不合格である（ノードの表がないファイルになるため）。出現が0件の場合は、検査に合格する。順序で検査しないと、前の値以下に変化した場合に、既存のノードの表を上書きして、上書きされた棋譜のヒットの全部が、別の棋譜の手数と分岐を保持するためである
  - テスト: `src-tauri/src/search/cache/format.rs` の `a_node_table_that_is_not_after_the_previous_one_is_refused`
- 出現が0件のノードの表は、正常である。削除された棋譜は、ファイルの表だけを置き換えて、ノードの表を残す。読み取れなかった棋譜は、空のノードの表で登録する
  - テスト: `src-tauri/src/search/store/snapshot.rs` の `a_tombstone_hides_the_hits_but_keeps_the_tables`
- 検査に合格する変化が残っている。判断した時点の記録では、手数（`tesuu`）が変化した場合は、誤った手数のヒットになる。世代（`gen`）が変化した場合は、その出現が、通知なしで検索の結果からなくなる。この2つは、この文書の作成では確認していない
- 判断した時点（コミット `1e2608fa`）の測定では、1ビットの反転の672通りのうち、513通りが展開に成功して、そのうち504通りは内容が変わっていた。測定し直していない
- 棋譜の大きさと更新時刻が変わらない限り、棋譜を読み取り直さないので、キャッシュが1回変化すると、変化した内容が残り続ける
- 検索は、ノードの表から位置を取得できないヒットを、開始局面の位置で返す（`src-tauri/src/search/query_service.rs`）。復元の時点の検査が、表の外のノードの ID を不合格にするので、通常は発生しない

## 不変条件

1. 状態が Y ではない間の検索は、`stale` が真である。索引を空にする関数（`restart`）は、R または B だけを設定する
   - テスト: `src-tauri/src/search/store/snapshot.rs` の `restarting_starts_from_an_empty_index`。`stale` の計算は、検査していない
2. 復元した索引は、U で配置する。差分の取り込みが終了するまで、Y にしない
   - テスト: `src-tauri/src/search/store/index_store.rs` の `an_installed_restore_says_it_is_still_updating`
3. 空の索引を、`Ready` として発行しない
   - テスト: `src-tauri/src/search/announce.rs` の `a_failed_build_is_empty_and_never_ready`
4. 古い `epoch` の構築と、差分の取り込みは、索引に書き込まないで、状態を発行しない。復元の完了は、この条件を満たさない（R×open）
   - テスト: `src-tauri/src/search/store/index_store.rs` の `a_write_from_an_older_epoch_is_refused`、`src-tauri/src/search/announce.rs` の `a_superseded_rescan_says_nothing`
5. 通常の起動では、U のまま終了しない。復元の後の差分の取り込みは、結果に関係なく、Y に遷移する。テストはない

## 設計の判断

- `open_project` は、どの状態からでも実行できる。実行中の処理を中断しないで、`epoch` で、古い処理の書き込みを拒否する
- 棋譜を読み取れなかった場合も、ファイルを索引に登録する。登録しない方法では、前の世代の出現が、索引に残るためである
- 棋譜を読み取り直すかどうかは、走査の結果の、大きさと更新時刻の比較だけで決定する（`src-tauri/src/search/read/fs_scan.rs` の `diff_snapshot`）。ファイルの表（`file_table`）を使用しない
- キャッシュの内容は、読み取った時点で検査する。検査していない値で、メモリを確保しない。ファイルの表は、ファイルの ID を配列の位置として使用するので、検査しないと、変化した値が、確保するメモリの大きさを決定するためである
- 検索は、ヒットのイベントを発行するたびに `tokio::task::yield_now` を呼び出す。呼び出さないと、全部のイベントが画面にまとめて届いて、途中の結果が表示されないためである
- セグメントとファイルの表は、値を列ごとの配列に格納する。二分探索はキーの配列だけを、出現を含めるかどうかの判定は世代と削除済みのフラグの配列だけを読み取るためである
- 棋譜を並列に処理する数は、CPU の数より1つ少ない数で、2から16の範囲である（`concurrency`）。CPU が12個の環境の3万局の測定（2026-12-13、`src-tauri/benches/search_bench.rs`）では、11個は12個より約4%遅く、8個より約14%速い。上限を16にする理由は、メモリの使用量である。8MiB のファイルを16個同時に読み取る場合の見積もりは、約1.3GB である
- 走査は、ワークスペースのルートのパスだけを解決して、ファイルごとには解決しない。ファイルごとに解決すると、読み取れない場所のパスと、前の走査の結果のパスが一致しなくなり、棋譜が削除されたと判定するためである
- 走査の結果のパスは、ファイルツリーのパスと同じ表記にする（`plain_spelling`）。画面が、ヒットの棋譜を、ファイルツリーから文字列の比較で検索するためである

## 次に実施する作業

### テストを作成する

- 「R×restore-ok: 復元が成功すると、索引の状態を更新中にして、差分の取り込みの後に準備完了にする」。`open_project` の処理を、`AppHandle` なしで呼び出せる関数に分ける必要がある
- 「R×restore-ng: 復元が失敗すると、索引を空にして、全件の構築を開始する」
- 「B×build-done: 全件の構築が完了すると、索引の状態を準備完了にする」
- 「B×build-fail: 全件の構築の前の走査が失敗すると、索引の状態を構築中のままにして、検索の結果を最新として返さない」
- 「U×open: 差分の取り込みの実行中に開き直すと、取り込みは索引に書き込まないで終了する」
- 「R×search: 復元中に検索すると、0件と、最新ではないことを返す」。`src-tauri/src/search/query_service.rs` に追加する
- cancel の5個のセルと、fs-event、diff-empty、diff-dirty、scan-fail、apply-done のセルは、上の6件で使用する、`AppHandle` なしで呼び出せる関数を作成した後に、作成するかどうかを決定する

### 決定する

- R×open: 前の open の復元が、新しい open より後に完了した場合に、索引を置き換えないようにするかどうか。推奨する選択肢は、復元した索引の配置と、復元が失敗した後の `restart` を、open が取得した `epoch` と照合してから実行することである。現在の動作では、前のワークスペースの索引が残る可能性がある
- B×fs-event: 全件の構築の間に変更された棋譜を、構築の完了の後に取り込むかどうか。推奨する選択肢は、構築の完了の後に、差分の取り込みを1回実行することである。復元の後と同じ処理になる
- B×build-fail: 画面に発行する状態（`Empty`）と、索引の状態（B）を一致させるかどうか。推奨する選択肢は、現在の動作を残して、テストを作成することである。どちらの状態でも、検索は `stale` が真の結果を返す
- 内容があるのに、局面が0件の棋譜（例: 見出しの途中で終了した KIF）を、内容がないことが正しい棋譜として数える動作を、変更するかどうか。現在は、`indexed` が真になり、設定の画面の「索引済み」に数える
- キャッシュにチェックサムを追加するかどうか。`docs/spec/screens/position-search.md` の「実装していない動作」に記載している

### 画面で動作確認する

- R×open: 棋譜が多いワークスペースを開いた直後に、別のワークスペースに切り替える。期待する結果: 局面検索のヒットが、切り替えた後のワークスペースの棋譜だけである
- B×fs-event: キャッシュがないワークスペースを開いて、全件の構築の間に、棋譜を1つ書き換える。その後は、ファイルを変更しない。期待する結果: 書き換えた後の局面で検索すると、その棋譜がヒットする（現在のコードでは、次にファイルが変更されるまで、ヒットしないと判断している）
