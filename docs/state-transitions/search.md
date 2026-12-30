# 状態遷移表: 局面検索の索引

対象は、`src-tauri/src/search/store/index_store.rs` の `IndexStore` と、`src-tauri/src/search/` の `indexing/`、`query.rs`、`status.rs`、`warnings.rs`、`cache/`、`read/`、`src-tauri/src/workspace/watch.rs` である。状態は、`IndexSnapshot` の `state`（型は `IndexState`）が保持する。

局面検索のモーダルの状態は、`docs/state-transitions/position-search-view.md` に記載している。画面の表示は、`docs/spec/screens/position-search.md` の「ステータスバー」「一覧に表示する文」「エラーの表示」「実装していない動作」と、`docs/spec/screens/settings.md` の、状態の節に記載している。この文書には、Rust の索引の状態と、画面に発行するイベントを記載する。

確認する動作: 索引が最新ではない場合、棋譜を読み取れなかった場合、ディスクのキャッシュが破損していた場合に、検索が、最新ではない結果を、最新の結果として返さないか。

## 要約

- 組み合わせは60個である。「テストなし」のセルは3個（B×fs-event、U×open、U×fs-event）、「仕様なし」のセルは1個（R×open）である
- 索引を開く処理（`Indexer::open`）と検索（`Searches::start`）は、`tauri` に依存しない。テストは、イベントを記録する `IndexHost` を渡して、開いてから準備が完了するまでを実行する（`src-tauri/src/search/indexing/tests.rs`、`src-tauri/src/search/query.rs`）
- 影響が最も大きい組み合わせは R×open（復元の実行中に、もう一度開く）である。前の `open` の復元は、完了した時点で、索引を置き換える。前のワークスペースの索引が、現在のワークスペースの索引として残る可能性がある（コードを読んで判断した。実行して確認していない）
- 次に実施する作業は、作成するテストが2件、決定する事項が5件、画面で動作確認する事項が2件である

## 状態

| ID  | 名前       | 条件式                  | 値を設定する箇所                |
| --- | ---------- | ----------------------- | ------------------------------- |
| E   | 索引がない | `IndexState::Empty`     | `IndexSnapshot` の初期値        |
| R   | 復元中     | `IndexState::Restoring` | `restart`                       |
| B   | 構築中     | `IndexState::Building`  | `restart`                       |
| U   | 更新中     | `IndexState::Updating`  | `install_restored`、`set_state` |
| Y   | 準備完了   | `IndexState::Ready`     | `set_state`                     |

- E は、アプリを起動してから、最初の `open` までの状態である。`open` の後には、E に戻らない
- R と B は、索引の内容を破棄した状態である。`restart` が、空のファイルの表と、空のバケットで、索引を作成し直す。R の間の検索は、必ず0件になる。B の間の検索は、その時点までに構築が書き込んだ棋譜だけが対象になる（構築は、64個の棋譜ごとに書き込む）
- U は、内容を破棄しない。復元した索引、または差分を適用する前の索引で検索できる
- `restart` が受け取る状態は、`Restart`（`Restoring` と `Building`）だけである。`IndexState` を受け取ると、索引を空にして `Ready` を設定するコードを記述できて、空の索引の0件を、最新の結果として返せるためである
  - テスト: `src-tauri/src/search/store/index_store.rs` の `restarting_starts_from_an_empty_index`
- 検索が判定するのは、`stale`（状態が Y ではないこと）だけである。`stale` は「結果が最新ではない可能性がある」という意味で、「索引が空である」という意味ではない。E、R、B、U は、`stale` では区別できない。画面は、状態の種類を、状態のイベント（`EVT_INDEX_STATE`）から取得する
- 索引は、状態の他に `epoch` を保持する。`restart` と `install_restored` が、`epoch` を増やす。`edit`、`set_state`、`snapshot_at` は、`epoch` が一致する場合だけ、書き込みと読み取りを実行する
  - テスト: `src-tauri/src/search/store/index_store.rs` の `every_restart_starts_a_new_epoch`、`an_ordinary_change_keeps_the_epoch_and_the_rest`
- `Workspace` は、索引の他に、棋譜の一覧（`Catalog`。パスごとの、ファイルの ID、大きさ、更新時刻）を保持する。差分の取り込みは、この一覧と、新しい走査の結果を比較する
- `IndexSnapshot` のフィールドは非公開である。索引を空にする関数は `restart` だけなので、空にすると同時に `Ready` にするコードは記述できない。空にした後に `set_state` で `Ready` にするコードは記述できる

## イベント

| ID         | 名前                             | 発生元                 |
| ---------- | -------------------------------- | ---------------------- |
| open       | ワークスペースを開く             | `Indexer::open`        |
| restore-ok | キャッシュからの復元が成功する   | `restore`（`open.rs`） |
| restore-ng | キャッシュからの復元が失敗する   | `restore`（`open.rs`） |
| build-done | 全件の構築が完了する             | `build_all`            |
| build-fail | 全件の構築の前の走査が失敗する   | `scan_in_background`   |
| fs-event   | 監視が、変更されたパスを通知する | `WorkspaceWatch`       |
| diff-empty | 走査の結果に差分がない           | `rescan`               |
| diff-dirty | 走査の結果に差分がある           | `rescan`               |
| scan-fail  | 差分の取り込みの走査が失敗する   | `rescan`               |
| apply-done | 差分の適用が完了する             | `rescan`               |
| search     | 検索する                         | `Searches::start`      |
| cancel     | 検索を中止する                   | `Searches::cancel`     |

- open は、フロントエンドが、ワークスペースのパスが決定した時点と、変更された時点で呼び出す。`Indexer::open` には、現在の状態を判定する分岐がない。最初に、ワークスペースの監視を開始する。監視を開始できなくても、処理を続ける
- restore-ok と restore-ng は、open の中で実行する復元の結果である。復元は、ブロッキングのスレッドで実行する。復元のスレッドが異常終了した場合も、restore-ng として処理する
- restore-ng の原因は、キャッシュがない、バージョンが異なる（`CACHE_VERSION`）、別のワークスペースのキャッシュである、索引のキャッシュではない、圧縮を展開できない、内容の検査が不合格である、のどれかである。どの原因も、利用者に表示しない。内容の検査は「キャッシュの検査」に記載する
- fs-event は、変更が800ミリ秒の間発生しなくなった後に発生する（`QUIET`）。変更が続いている場合も、最初の変更から3秒で発生する（`MAX_WAIT`）。索引が変更されたパスを受け取るのは、パスを受け取るチャネルを登録した後だけである。登録するのは、復元が成功した直後と、全件の構築の完了の後である（`Workspace::start_ingest`）。監視が動作していない間は、ファイルツリーを取得するたびに、ワークスペースのルートを通知する（`on_tree_returned`）
  - テスト: `src-tauri/src/workspace/watch.rs` の `changes_are_delivered_once_after_the_quiet_wait`、`steady_changes_are_delivered_within_the_max_wait`、`the_index_rereads_the_whole_root_whenever_the_tree_is_returned_unwatched`
- diff-empty、diff-dirty、scan-fail は、差分の取り込み（`rescan`）の走査の結果である。差分の取り込みは、ワークスペースごとに1つのタスクが、順に1つずつ実行する（`Workspace::ingest`）。復元の後は、fs-event を待たないで、必ず1回実行する（`FirstIngest::ScanNow`）。監視が通知したパスの全部が、一覧にある棋譜の書き換えの場合は、その棋譜だけを確認し直して、全件を走査しない（`Catalog::restat`）。復元または全件の構築の後の、1回目の差分の取り込みは、必ず全件を走査する
  - テスト: `src-tauri/src/search/catalog.rs` の `rechecking_a_rewritten_kifu_matches_a_full_rescan`、`anything_but_a_rewrite_needs_a_full_rescan`
- scan-fail は、この文書で追加した ID である
- 条件が成立しなくなるイベントは、Y の diff-dirty（索引が最新ではなくなる）である。値を変更しない再初期化は、同じワークスペースの open である（索引を破棄して、復元し直す）。処理の途中の操作は、R、B、U の open である。処理の失敗は、restore-ng、build-fail、scan-fail である
- 差分の取り込みの間に届いた fs-event は、次の1回の取り込みにまとめて処理する

## 遷移

Rust のテストは、関数の名前で示す。ファイルの名前を記載していないテストは、`src-tauri/src/search/indexing/tests.rs` にある。発行する内容だけを検査するテストは、`src-tauri/src/search/status.rs` にある。

### 全部の状態

- search: 状態を変更しない。検索を開始した時点の索引で検索して、`stale`（状態が Y ではない場合に真）を、検索の開始のイベントで発行する
  - テスト: `src-tauri/src/search/query.rs` の `a_result_from_an_index_that_is_not_ready_is_stale`、`hits_are_streamed_in_chunks_with_the_path_of_each_file_once`
- cancel: 状態を変更しない。要求の ID に対応する検索を中止する。索引の状態を参照しない
  - テスト: `src-tauri/src/search/query.rs` の `a_search_cancelled_before_the_first_chunk_says_nothing_more`、`a_search_cancelled_while_streaming_still_ends`

### E（索引がない）

- open: R に遷移する。ワークスペースの監視を開始して、索引を空にして、画面に `Restoring` を発行する。復元を開始する
  - テスト: `a_workspace_without_a_cache_is_built_from_every_kifu`
- restore-ok、restore-ng、build-done、build-fail、fs-event、diff-empty、diff-dirty、scan-fail、apply-done: 発生しない。復元、構築、差分の取り込みは、open が開始する

### R（復元中）

- open: 仕様なし。R のまま、`epoch` を増やして、復元を開始し直す。前の open の復元は、中断しない。前の復元は、完了した時点で、`epoch` を照合しないで、索引を置き換える（成功した場合は U、失敗した場合は B）。前の復元が、新しい復元より後に完了した場合は、前のワークスペースの索引が残る
- restore-ok: U に遷移する。復元した索引を配置して、画面に `Updating` を発行する。変更されたパスを受け取るチャネルを登録して、差分の取り込みを開始する。`Ready` にしない理由は、キャッシュを書き込んだ後に変更された棋譜を、まだ取り込んでいないためである
  - テスト: `a_restored_index_takes_in_what_changed_while_the_app_was_closed`、`src-tauri/src/search/store/index_store.rs` の `an_installed_restore_says_it_is_still_updating`
- restore-ng: B に遷移する。索引を空にして、ワークスペースを走査する。走査が成功した場合は、画面に `Building` を発行して、全件の構築を開始する
  - テスト: `a_workspace_without_a_cache_is_built_from_every_kifu`。復元が失敗する条件は、`src-tauri/src/search/cache/checkpoint.rs` の `restoring_without_a_checkpoint_fails`、`a_checkpoint_of_another_project_is_refused_even_under_the_same_key`、`src-tauri/src/search/cache/format.rs` の `superseded_and_newer_versions_are_refused` が検査する
- build-done、build-fail: 発生しない。構築は、B で開始する
- fs-event、diff-empty、diff-dirty、scan-fail、apply-done: 発生しない。差分の取り込みは、U と Y で実行する。前の open が開始した処理は、「実行中に開き直した場合」に記載する

### B（構築中）

- open: R に遷移する。索引を空にして、復元を開始する。実行中の構築は、中断しない。構築の次の書き込みは、`epoch` が一致しないので拒否されて、構築は終了する
  - テスト: `a_workspace_opened_during_a_build_replaces_it`、`src-tauri/src/search/store/index_store.rs` の `a_write_from_an_older_epoch_is_refused`
- restore-ok、restore-ng: 発生しない。復元は、R で完了する
- build-done: Y に遷移する。画面に `Ready` を発行する。変更されたパスを受け取るチャネルを登録して、キャッシュを書き込む
  - テスト: `a_workspace_without_a_cache_is_built_from_every_kifu`
- build-fail: B のままである。画面には `Empty` と、走査の失敗のフラグ（`scan_failed`）を発行する。`open_project` は、エラーを返す。`Ready` にしない理由は、空の索引の0件を、最新の結果として返さないためである
  - テスト: `a_build_that_cannot_scan_never_becomes_ready`
- fs-event: 状態を変更しない。索引は、変更されたパスを受け取らない。パスを受け取るチャネルを、構築の完了の後に登録するためである。「全件の構築の間の変更」に記載する。テストなし
- diff-empty、diff-dirty、scan-fail、apply-done: 発生しない。差分の取り込みは、U と Y で実行する

### U（更新中）

- open: R に遷移する。索引を空にして、復元を開始する。実行中の差分の取り込みは、中断しない。取り込みの次の書き込みは拒否されて、取り込みは、画面に何も発行しないで終了する。テストなし。`epoch` が一致しない書き込みを拒否することだけを、`src-tauri/src/search/store/index_store.rs` の `a_write_from_an_older_epoch_is_refused` が検査する
- restore-ok、restore-ng、build-done、build-fail: 発生しない
- fs-event: 状態を変更しない。実行中の差分の取り込みが終了した後に、次の差分の取り込みを開始する。テストなし
- diff-empty: Y に遷移する。棋譜の一覧だけを更新して、画面に `Ready` を発行する
  - テスト: `a_restored_index_without_changes_becomes_ready`
- diff-dirty: U のままである。削除された棋譜の出現を無効にして、変更された棋譜と、追加された棋譜を読み取る。画面に `Updating` と、差分の件数を発行する
  - テスト: `a_restored_index_takes_in_what_changed_while_the_app_was_closed`
- scan-fail: Y に遷移する。警告のイベント（`EVT_INDEX_WARN`）を1件発行して、画面に `Ready` と、走査の失敗のフラグを発行する
  - テスト: `a_restored_index_becomes_ready_even_when_the_first_scan_fails`
- apply-done: Y に遷移する。棋譜の一覧を更新して、画面に `Ready` を発行する。キャッシュの書き込みを予約する
  - テスト: `a_restored_index_takes_in_what_changed_while_the_app_was_closed`

### Y（準備完了）

- open: R に遷移する。索引を空にして、復元を開始する
  - テスト: `what_a_previous_workspace_still_reports_does_not_reach_the_next_one`
- restore-ok、restore-ng、build-done、build-fail、apply-done: 発生しない
- fs-event: 状態を変更しない。差分の取り込みを開始する
  - テスト: `changes_from_the_watch_are_taken_in`
- diff-empty: Y のままである。棋譜の一覧だけを更新する。画面に `Ready` を発行する
  - テスト: `a_change_without_a_difference_only_reports_ready`
- diff-dirty: U に遷移する
  - テスト: `changes_from_the_watch_are_taken_in`
- scan-fail: Y のままである。警告のイベントを1件発行して、画面に `Ready` と、走査の失敗のフラグを発行する。索引は、最後に走査できた時点の内容である
  - テスト: `a_failed_rescan_keeps_the_index_and_says_so`

## 実行中に開き直した場合

- 全件の構築と、差分の取り込みは、open で中断しない。1回の open が開始した処理の、索引への書き込みと、状態、進行、警告の発行は、全部 `IndexRun`（`src-tauri/src/search/indexing/run.rs`）のメソッドを使用する。`IndexRun` は、open が取得した `epoch` を保持して、索引の `epoch` と一致しない場合は、何も実行しないで `Superseded` を返す
- 開き直した後に完了した構築は、変更されたパスを受け取るチャネルを登録しないで終了する
- 差分の取り込みのタスクと、キャッシュを書き込むタスクは、次のワークスペースのタスクを開始した時点で中止する（`IngestTasks`）
- 前のワークスペースの fs-event は、2回目の open で届かなくなる。監視を開始し直すと、変更されたパスを受け取るチャネルを解除するためである
- 復元の完了だけは、`epoch` を照合しない。`install_restored` と、復元が失敗した後の `restart` は、新しい `epoch` を取得して、索引を置き換える（R×open）
- 画面は、イベントの登録が完了した後に `open_project` を呼び出す。先に呼び出すと、最初の `Restoring` を受け取れないためである。登録に失敗した場合も呼び出す
- 棋譜の一覧（`Ledger`）は、`IndexRun` と一緒に、1つの `Workspace` が保持する。索引が新しいワークスペースのもので、一覧が前のワークスペースのものである組み合わせで書き込むと、前のワークスペースの `FileId` で、新しい索引の棋譜を削除済みにするためである

## 走査の失敗

- 全件の構築の前の走査の失敗（build-fail）と、差分の取り込みの走査の失敗（scan-fail）は、発行する状態が逆である。build-fail は `Empty`、scan-fail は `Ready` である。残っている索引があるかどうかが、逆であるためである
- scan-fail で `Ready` にする理由は、索引が、最後に走査できた時点の内容で正常であり、差分を適用していないだけであるためである。`Ready` にしないと、U が最後の状態になり、検索は `stale` のまま、設定の画面の表示は処理中のままになる。利用者が走査をやり直す操作はない
- 警告の文も、2つの場合で分ける（`IndexSurvival`）。scan-fail は、索引が最後に走査できた時点のままであることを示す（`Kept`）。build-fail は、索引を破棄した後なので、同じ文にしない（`Gone`）
  - テスト: `src-tauri/src/search/warnings.rs` の `a_thrown_away_index_is_not_described_as_intact`
- 全件を走査しない差分の取り込みは、読み取れない場所があるかどうかを確認しないので、前の全件の走査の結果（`Ledger::partially_unreadable`）を引き継ぐ
  - テスト: `a_folder_that_became_unreadable_keeps_its_kifu`（Unix だけで実行する）
- 走査が完了しても、一部の場所を読み取れない場合がある。その場所の下の棋譜は、前の走査の結果を引き継いで、索引に残す。場所が分からない失敗がある場合は、その回の差分の削除を適用しない

## 状態の発行

- 画面に発行する状態のペイロードは、`src-tauri/src/search/status.rs` の `IndexStatus::payload` だけが作成する。`IndexStatePayload` のフィールドは非公開なので、他のモジュールで作成すると、コンパイルできない。呼び出す側がペイロードを作成すると、フラグを保持していない側が、フラグなしのペイロードで、画面の表示を上書きするためである
- 警告の文（走査の失敗、読み取れない場所、構築の失敗）は、`src-tauri/src/search/warnings.rs` だけが作成する
  - テスト: `src-tauri/src/search/warnings.rs` の `no_user_message_carries_internal_words`
- 画面の2つの数値は、ファイルの表から取得する。「対象ファイル」は、削除済みを除いた全部の棋譜の数である。「索引済み」は、そのうち `indexed` が真の棋譜の数である（`FileTable::counts`）。2つの差が、検索の結果に含まれない棋譜の数になるのは、Y の場合だけである
  - テスト: `a_workspace_without_a_cache_is_built_from_every_kifu`、`src-tauri/src/search/store/file_table.rs` の `a_file_that_could_not_be_indexed_is_live_but_not_indexed`
- 進行のイベントは、全件の構築と差分の取り込みの両方で、100ミリ秒以上の間隔を空けて発行する（`REPORT_INTERVAL`）。棋譜ごとに発行すると、イベントの送信がワーカースレッドを占有するためである
- 読み取れなかった場所の警告の文は、対象をフォルダと断定しない。属性を取得できなかったファイルも、場所として記録するためである
- 構築の間の「索引済み」は、ファイルの表ではなく、構築の処理が数えた値である。索引への書き込みは、64個の棋譜ごとに実行するためである
- 差分の進行のイベントは、削除を適用した後に発行する。削除の分は、件数に関係なく1回だけ発行する。先に発行すると、「索引済み」が「対象ファイル」より大きくなるためである

## 全件の構築の間の変更

- 全件の構築（B）の間に変更された棋譜は、次の fs-event まで、索引に反映されない。構築が保持する棋譜の一覧は、構築の前に走査した時点のものである。変更されたパスを受け取るチャネルを登録した後に、棋譜が変更されない場合は、その棋譜は、古い内容のまま残る
- ファイルツリーへのイベントは、索引の準備を待たないので、構築の間も届く
- 復元の後は、差分の取り込みを必ず1回実行するので、この状態にならない

## 読み取れなかった棋譜

棋譜の読み取りの結果は4つである。4つの全部で、ファイルを索引に登録する。登録しないと、ファイルの世代（`gen`）が増えないで、前の世代の出現が、索引に残るためである。

| 読み取りの結果             | 警告 | 局面       | `indexed` |
| -------------------------- | ---- | ---------- | --------- |
| 読み取れた                 | なし | 追加する   | 真        |
| 失敗した                   | あり | 追加しない | 偽        |
| 内容がある、局面がない棋譜 | なし | 追加しない | 真        |
| 内容がないファイル         | なし | 追加しない | 偽        |

- 3行目と4行目は `KifuContent::Nothing` で、`looks_intentional` が真の場合と、偽の場合である。`looks_intentional` は、ファイルの内容が、空白、BOM、NUL だけではない場合に真になる（`is_blank`）
  - テスト: `src-tauri/src/search/read/tests.rs` の `an_empty_file_is_rejected_but_a_moveless_kifu_is_not`、`src-tauri/src/search/index/file.rs` の `a_genuinely_empty_kifu_is_not_a_failure`、`a_zero_byte_file_is_not_a_genuinely_empty_kifu`、`a_file_with_only_whitespace_or_a_bom_is_not_a_genuinely_empty_kifu`
- `indexed` は、「局面を追加したかどうか」ではない。3行目の棋譜は、局面を追加しないが、真である。このアプリが新しく作成した棋譜がこの形式で、内容がないことが正しい状態である。失敗として数えると、棋譜を1つ作成するたびに、設定の画面の表示が警告になる
- 1行目の棋譜は、開始局面を必ず追加するので、局面が1つ以上ある
- 索引に追加する局面があるかどうかは、`says_nothing` だけが判定する。条件を他の場所に記述すると、2つの条件の差が、索引に追加されない局面になるためである。指し手が1つもなく、見出しも、コメントもなく、開始局面が、平手の局面、または駒が1枚もない局面である記録を、追加する局面がないと判定する。駒が1枚もない局面になるのは、盤面の文がない CSA である。投了などの、指し手ではない手は、指し手として数えない
- 読み取れた棋譜が、最後まで読み取れているとは限らない。読み取りのライブラリ（oxshogi）は、どの種類の行でもない行を読み飛ばす。読み飛ばした行があり、追加する局面がない記録は、読み取りの失敗にする（`recognised`）。判断した時点の記録では、oxshogi は、指し手として読み取れたが指せない手がある棋譜を、読み取りの失敗にする。oxshogi の処理は、この文書の作成では確認していない
- CSA の棋譜は、終局の文（`%` で開始する行）より後の行で読み取りが失敗した場合に、その行の前までを読み取り直す（`src-tauri/src/search/read/formats.rs` の `parse_csa`）
- CSA の棋譜は、画面と同じライブラリ（oxshogi）の規則だけで読み取る。画面で開くことができる棋譜を、索引に追加するためである。盤面の行（`P1` から `P9`）を読み取れない場合は、oxshogi がその行を読み飛ばすので、画面と索引の局面から、その段の駒がなくなる。警告は表示しない
  - テスト: `src-tauri/src/search/read/tests.rs` の `what_the_viewer_opens_the_index_reads`、`what_the_viewer_refuses_the_index_refuses`
- 読み取り直すかどうかは、走査の結果の、大きさと更新時刻の比較だけで決定する。ファイルの表は使用しない
- 読み取れなかった理由の警告は、全件の構築でも、差分の取り込みでも、棋譜ごとに1件ずつ、警告のイベントで発行する
- 8MiB を超えるファイルは、読み取らないで失敗にする（`SIZE_LIMIT`）。デコードした内容を文字コードごとに保持するので、棋譜ではない大きいファイルが、メモリを大量に使用するためである。上限は、判断した時点に収集していた609件の棋譜の最大の大きさ（669KB）の、約12倍である
- 追加する局面がない棋譜の、開始局面を追加しない理由は、平手の開始局面の検索で、内容がない棋譜の全部がヒットするためである
- 指し手ではない手を、指し手として数えない理由は、棋譜ではない文の行を、oxshogi が、名前だけの特殊な手として読み取る場合があるためである。判断した時点の記録で、この文書の作成では確認していない

## 指せない手がある棋譜

- 読み取れた棋譜でも、索引を構築する処理が指せない手を検出すると、警告を追加して、その変化の処理を終了する。終了するのは、その変化だけである。指せない手と、それより前の手に付いた変化は、処理する。指せない手より後の手に付いた変化は、処理しない
  - テスト: `src-tauri/src/search/index/walk.rs` の `an_unplayable_move_in_a_variation_leaves_the_mainline_indexed`、`the_warning_names_the_move_the_builder_stopped_at`
- 警告は、終了した変化を示す。その先の、追加されなかった変化の数は示さない
- 指せない手と判定するのは、移動元に手番の駒がない手、自分の駒または玉を取る手、成れない駒が成る手、持ち駒にない駒を打つ手、駒がある升に打つ手である。王手を放置する手と二歩は、反則の手であるが、適用して索引に追加する

## キャッシュ

- キャッシュは、OS のキャッシュのフォルダの `obs-shogi/index/` に、ワークスペースごとの名前（パスのハッシュの、16進の64文字）で保存する。アプリの外で変更される可能性があるので、索引の外部の入力として扱う
- キャッシュを書き込むのは、2か所である。全件の構築の直後と、差分を索引に書き込んでから、10秒の間、次の書き込みがない場合である。前の書き込みから、5分は空ける（`CHECKPOINT_PACE`）。監視にチャネルを登録できなかった場合も、復元の後の取り込みが索引に書き込んだ差分は、キャッシュに書き込む。差分を書き込まなかった場合は、書き込まない。書き込まないでアプリを終了すると、次の起動の差分の取り込みが、その分を読み取り直す
  - テスト: `src-tauri/src/search/indexing/workspace.rs` の `checkpoints_wait_for_quiet_and_keep_their_distance`、`a_new_notice_restarts_the_quiet_wait`、`a_checkpoint_waits_for_the_rescan_in_progress`、`a_reopened_workspace_takes_no_checkpoint_and_starts_no_task`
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
- キャッシュの書き込みは、同時に1つだけ実行する（`src-tauri/src/search/cache/checkpoint.rs` の `ONE_WRITER`）。`<名前>.tmp` の名前がワークスペースごとに1つなので、同時に実行すると、書き込みの途中の内容を上書きするためである

## キャッシュの検査

キャッシュは、チェックサムなしで圧縮する。ビットが変化したキャッシュは、展開に成功する場合がある。展開に成功したキャッシュは、`src-tauri/src/search/cache/format.rs` の `decode` が検査する。検査が判定するのは、値が範囲の中にあるかどうかである。範囲の中の別の値に変化した場合は、検査に合格する。

- ファイルの ID が、ファイルの表の範囲の外である場合と、長さが、残りのバイト数より大きい場合は、不合格である
  - テスト: `src-tauri/src/search/cache/format.rs` の `a_file_id_from_a_corrupt_cache_cannot_decide_how_much_to_allocate`、`a_corrupt_length_cannot_decide_how_much_to_allocate`
- 局面のキーが、保存されているバケットと一致しない場合と、バケットの中の順序が不正な場合は、不合格である
  - テスト: `src-tauri/src/search/cache/format.rs` の `a_bucket_that_is_out_of_order_or_in_the_wrong_place_is_refused`
- ノードの ID と、分岐の範囲が、表の外である場合は、不合格である。出現があるのに、ノードの表がないファイルも、不合格である
  - テスト: `src-tauri/src/search/cache/format.rs` の `an_occurrence_that_points_nowhere_is_refused`、`a_fork_range_outside_the_table_is_refused`
- ノードの表のファイルの ID は、順序で検査する。前の値以下の値は、不合格である。前の値より後の値に変化した場合は、元の ID のファイルに出現があれば、不合格である（ノードの表がないファイルになるため）。出現が0件の場合は、検査に合格する。順序で検査しないと、前の値以下に変化した場合に、既存のノードの表を上書きして、上書きされた棋譜のヒットの全部が、別の棋譜の手数と分岐を保持するためである
  - テスト: `src-tauri/src/search/cache/format.rs` の `node_tables_must_come_in_the_order_of_the_file_ids`
- 出現が0件のノードの表は、正常である。削除された棋譜は、ファイルの表だけを置き換えて、ノードの表を残す。読み取れなかった棋譜は、空のノードの表で登録する
  - テスト: `src-tauri/src/search/store/contents.rs` の `deleting_hides_the_hits_and_leaves_the_segments`
- 検査に合格する変化が残っている。判断した時点の記録では、手数（`tesuu`）が変化した場合は、誤った手数のヒットになる。世代（`gen`）が変化した場合は、その出現が、通知なしで検索の結果からなくなる。この2つは、この文書の作成では確認していない
- 判断した時点（コミット `1e2608fa`）の測定では、1ビットの反転の672通りのうち、513通りが展開に成功して、そのうち504通りは内容が変わっていた。測定し直していない
- 棋譜の大きさと更新時刻が変わらない限り、棋譜を読み取り直さないので、キャッシュが1回変化すると、変化した内容が残り続ける
- 検索は、ノードの表から位置を取得できない出現を、ヒットに含めない（`src-tauri/src/search/query.rs` の `chunk_payload`）。復元の時点の検査が、表の外のノードの ID を不合格にするので、通常は発生しない

## 不変条件

1. 状態が Y ではない間の検索は、`stale` が真である。索引を空にする関数（`restart`）は、R または B だけを設定する
   - テスト: `src-tauri/src/search/store/index_store.rs` の `restarting_starts_from_an_empty_index`、`src-tauri/src/search/query.rs` の `a_result_from_an_index_that_is_not_ready_is_stale`
2. 復元した索引は、U で配置する。差分の取り込みが終了するまで、Y にしない
   - テスト: `src-tauri/src/search/store/index_store.rs` の `an_installed_restore_says_it_is_still_updating`
3. 空の索引を、`Ready` として発行しない
   - テスト: `src-tauri/src/search/status.rs` の `a_failed_build_is_empty_and_never_ready`、`a_build_that_cannot_scan_never_becomes_ready`
4. 古い `epoch` の構築と、差分の取り込みは、索引に書き込まないで、状態、進行、警告を発行しない。復元の完了は、この条件を満たさない（R×open）
   - テスト: `src-tauri/src/search/store/index_store.rs` の `a_write_from_an_older_epoch_is_refused`、`a_run_of_a_previous_workspace_neither_writes_nor_emits`、`a_workspace_opened_during_a_build_replaces_it`
5. 通常の起動では、U のまま終了しない。復元の後の差分の取り込みは、結果に関係なく、Y に遷移する
   - テスト: `a_restored_index_without_changes_becomes_ready`、`a_restored_index_becomes_ready_even_when_the_first_scan_fails`

## 設計の判断

- `open_project` は、どの状態からでも実行できる。実行中の処理を中断しないで、`epoch` で、古い処理の書き込みを拒否する
- 棋譜を読み取れなかった場合も、ファイルを索引に登録する。登録しない方法では、前の世代の出現が、索引に残るためである
- 棋譜を読み取り直すかどうかは、走査の結果の、大きさと更新時刻の比較だけで決定する（`src-tauri/src/search/catalog.rs` の `Catalog::rescanned`）。ファイルの表（`file_table`）を使用しない
- キャッシュの内容は、読み取った時点で検査する。検査していない値で、メモリを確保しない。ファイルの表は、ファイルの ID を配列の位置として使用するので、検査しないと、変化した値が、確保するメモリの大きさを決定するためである
- 検索は、ヒットのイベントを発行するたびに `tokio::task::yield_now` を呼び出す。呼び出さないと、全部のイベントが画面にまとめて届いて、途中の結果が表示されないためである
- セグメントは、キーと出現を別の配列に格納する。二分探索が、キーの配列だけを読み取るためである
- 棋譜を並列に処理する数は、CPU の数より1つ少ない数で、2から16の範囲である（`concurrency`）。CPU が12個の環境の3万局の測定（2026-12-13、`src-tauri/benches/search_bench.rs`）では、11個は12個より約4%遅く、8個より約14%速い。上限を16にする理由は、メモリの使用量である。8MiB のファイルを16個同時に読み取る場合の見積もりは、約1.3GB である
- 走査は、ワークスペースのルートのパスだけを解決して、ファイルごとには解決しない。ファイルごとに解決すると、読み取れない場所のパスと、前の走査の結果のパスが一致しなくなり、棋譜が削除されたと判定するためである
- 走査の結果のパスは、ファイルツリーのパスと同じ表記にする（`plain_spelling`）。画面が、ヒットの棋譜を、ファイルツリーから文字列の比較で検索するためである

## 次に実施する作業

### テストを作成する

- 「U×open: 差分の取り込みの実行中に開き直すと、取り込みは索引に書き込まないで終了する」。`src-tauri/src/search/indexing/tests.rs` に追加する。取り込みの途中で停止させる方法が必要である
- 「U×fs-event: 差分の取り込みの間に届いた変更を、次の1回の取り込みで処理する」。必要な準備は、U×open のテストと同じである
- B×fs-event のテストは、下の「決定する」の結果に従って作成する

### 決定する

- R×open: 前の open の復元が、新しい open より後に完了した場合に、索引を置き換えないようにするかどうか。推奨する選択肢は、復元した索引の配置と、復元が失敗した後の `restart` を、open が取得した `epoch` と照合してから実行することである。現在の動作では、前のワークスペースの索引が残る可能性がある
- B×fs-event: 全件の構築の間に変更された棋譜を、構築の完了の後に取り込むかどうか。推奨する選択肢は、構築の完了の後に、差分の取り込みを1回実行することである。復元の後と同じ処理になる
- B×build-fail: 画面に発行する状態（`Empty`）と、索引の状態（B）を一致させるかどうか。推奨する選択肢は、現在の動作を残すことである。どちらの状態でも、検索は `stale` が真の結果を返す
- 内容があるのに、局面が0件の棋譜（例: 見出しの途中で終了した KIF）を、内容がないことが正しい棋譜として数える動作を、変更するかどうか。現在は、`indexed` が真になり、設定の画面の「索引済み」に数える
- キャッシュにチェックサムを追加するかどうか。`docs/spec/screens/position-search.md` の「実装していない動作」に記載している

### 画面で動作確認する

- R×open: 棋譜が多いワークスペースを開いた直後に、別のワークスペースに切り替える。期待する結果: 局面検索のヒットが、切り替えた後のワークスペースの棋譜だけである
- B×fs-event: キャッシュがないワークスペースを開いて、全件の構築の間に、棋譜を1つ書き換える。その後は、ファイルを変更しない。期待する結果: 書き換えた後の局面で検索すると、その棋譜がヒットする（現在のコードでは、次にファイルが変更されるまで、ヒットしないと判断している）
