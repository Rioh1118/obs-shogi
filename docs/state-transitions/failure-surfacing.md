# 決定表: 失敗ごとの通知の種類と表示する場所

対象は、アプリの処理の失敗を、利用者に表示するコードである。通知の種類（`NotifyTier`）と表示の形式（`NotifyPresentation`）は `src/shared/lib/notification/types.ts` が定義する。アプリの全体に表示する通知は `src/shared/ui/notification/NotificationLayer.tsx` が、画面の中に表示する通知は `src/shared/ui/notification/InlineNotice.tsx` が表示する。この2つを、この文書では「通知の仕組み」と記載する。

この文書には、失敗ごとの ID、発生する場所、通知の種類、表示する場所を記載する。表示する文とボタンは、仕様書（`docs/spec/`）の「エラーの表示」の節に記載している。エラーバウンダリの一覧は `docs/spec/screens/app-layout.md` の「エラーバウンダリ」に記載していて、この文書には記載しない。

確認する動作: 利用者に表示していない失敗は、どれか。通知の種類は、利用者が復帰するために必要な操作と一致しているか。

## 要約

- ID がある失敗は65個である。F で開始する ID が54個（F-1 から F-53。F-12 は F-12a と F-12b に分かれる）、G で開始する ID が11個である
- 利用者に表示していない失敗は、「利用者に表示していない失敗」の節に記載した14個と、F-4、F-7、F-12a の一部である。影響が最も大きい失敗は、F-12a のうち、指し手を追加した後の保存の失敗である。保存が失敗しても、画面は変化しないで、利用者は、棋譜を保存できていないことを確認できない
- テストは、通知の種類を検査しているテストを確認した項目だけに記載している。テストの記載がない項目は、テストの有無を確認していない。`README.md` の「表の形式」が要求する、テストの名前または「テストなし」の記載は、完了していない
- 次に実施する作業は、テストの有無の確認が1件、決定する事項が4件である

## 条件

通知の種類は、失敗の重大さではなく、利用者が復帰するために必要な操作で決定する。

| ID  | 条件                                   | 通知の種類 |
| --- | -------------------------------------- | ---------- |
| C1  | 利用者の操作が必要ではない             | `info`     |
| C2  | 同じ操作をもう一度実行すると成功しうる | `warning`  |
| C3  | 同じ操作を繰り返しても成功しない       | `danger`   |
| C4  | アプリの中の操作では復帰できない       | `fatal`    |
| C5  | 利用者に表示してはならない             | `silent`   |

- C3 では、利用者が次に実行する操作が、失敗ごとに異なる。通知の本文に、次に実行する操作を記載する
- C5 は、失敗しても動作に影響がないことを、仕様で定めている失敗である。表示しないことを決定した失敗と、処理を記載していない失敗を区別するために、種類として定義している。`silent` の通知は、`notificationReducer` が破棄する
- 失敗の種類ごとに通知の種類が異なる失敗は、関数または定数が対応を保持する。ファイルの操作は `fsErrorTier`（`src/entities/file-tree/api/error.ts`）、棋譜を盤に表示できない失敗は `kifuLoadFailureTier`、定跡は `bookNoticeTier`、エンジンの起動は `ENGINE_START_FAILURE_NOTICES` である

## 通知の種類と表示の形式

- 通知の種類は、アイコンと、読み上げの役割を決定する（`src/shared/ui/notification/tiers.ts`）。`info` と `warning` は `status`、`danger` と `fatal` は `alert` である。4つの背景の色の差は小さいので、種類は、アイコンと文で区別する
- 表示の形式は、通知の種類と別に、通知するコードが指定する。形式は3つである（`toast`、`banner`、`modal`）。形式ごとの表示の位置と、同時に表示する数は、`docs/spec/screens/system-dialogs.md` の「通知の表示」に記載している
- 自動で閉じる通知には、ボタンを指定できない。`banner` には、ボタンを1つ以上指定する。どちらも、`NotifyRequest` の型で強制している
- 通知が残る期間は、形式で異なる。自動で閉じる通知は、6秒で閉じる。ポインタが上にある間は閉じない。通知のバーは、利用者が閉じるまで、または通知したコードが取り消すまで残る（`dismissByKey`）。モーダルの通知は、利用者が閉じるまで残る
- 同じ失敗が繰り返し発生する通知は、`dedupeKey` を指定して、1つにまとめて件数を表示する
- 画面の中の通知（`InlineNotice`）は、位置を、配置するコンポーネントが決定する。通知の種類とボタンの表示は、アプリの全体の通知と同じコンポーネント（`Notice`）を使用する
- `dedupeKey` でまとめた通知は、本文と種類が最後の通知の値になる。位置は変わらない。最後の通知に操作の指定がない場合は、前の操作を残す。復帰の操作がない表示になることを防ぐためである。操作を削除する場合は、`actions` に空の配列を指定する。通知のコードが後から取り消す通知には、件数を加算しない `dismissKey` を指定する
- 実行しても失敗が解消しない操作を、通知に指定しない。利用者が同じボタンを繰り返し押すためである。操作の失敗の文（`failureBody`）には、次に実行する操作を記載する
- 通知の操作が失敗した場合は、同じ通知の中に失敗の文を表示する。操作は、もう一度実行できる

## 規則

項目は「ID: 発生する場所。通知の種類。表示する場所」の順序で記載する。通知の仕組みを使用しない失敗は、通知の種類の代わりに「通知の仕組みを使用しない」と記載する。通知するコンポーネントのテストは `src/app/providers/bridges/__tests__/` にある。

### 起動と設定

- F-1: 設定の読み込みの失敗。通知の仕組みを使用しない。`RequireRootDir` が起動の画面に戻して、起動の画面（`StartScreen`）が理由を表示する（`docs/spec/screens/boot.md` の「エラーの表示」）
- F-38: 設定の書き込みの失敗。`app-config` の `error` に保持しないで、呼び出すコードに返す。ワークスペースの変更（`chooseRootDir`）は、起動の画面では F-1 と同じ位置に、設定の画面では「棋譜のフォルダ」の節の中に表示する。使用するプリセットの保存（`setLastPresetId`）は、`engine-presets` の `selectionSaveFailure` に保持して、`PresetsFileBridge` が `warning` の通知のバーで表示する。`setRootDir` と `chooseEngineRoot` の失敗は、呼び出すコードが表示する
- F-49: 対局を開始するパネルで、対局の設定を保存できない。`warning`。通知のバー。対局は開始する（`docs/spec/features/game-play.md` の「対局を開始するパネル」）
  - テスト: `src/widgets/game-start/ui/__tests__/gameStartModal.test.tsx` の「設定を保存できなくても始め、通知で知らせる（F-49）」
- F-50: 詰み探索の設定、または表示の設定を保存できない。`warning`。設定のタブの中の `InlineNotice`（`MateSearchSection`、`DisplayTab`）

### 検討とエンジン

- F-2: 検討の開始の拒否。`warning`。通知のバー（`AnalysisRefusalBridge`）。拒否の文は `src/entities/analysis/model/refusals.ts` が保持する。ボタンは、エンジンを起動し直すと復帰する拒否では「再起動」、その他の拒否では「設定を開く」である（`docs/spec/screens/analysis-pane.md` の「エラーの表示」）
  - テスト: `src/app/providers/bridges/__tests__/bridgeNotices.test.tsx` の「断りの文をそのまま本文にした、warning の帯を出す」、`analysisRefusalBridge.test.tsx` の「再起動で直らない断りは設定へ送る」
- F-4: 検討のイベントをリッスンできない。`warning`。F-2 と同じ通知のバー。リッスンし直す処理はないので、その後の検討の開始は、同じ拒否を表示する。局面検索のイベントをリッスンできない場合は、`console.error` だけを出力する
- F-6: 検討の開始の失敗。`warning`。F-2 と同じ通知のバー
- F-7: 検討の停止の失敗。表示は、停止を送った処理によって異なる
  - 利用者が検討を中断した場合（`stopAnalysis`）: 通知の仕組みを使用しない。エンジンの状態を「応答なし」にする（`reportUnreachable`）。その後の表示は `docs/spec/screens/analysis-pane.md` の「エラーの表示」に記載している
  - アプリの処理が停止を送った場合（`sendStopQuietly`。例: 使用しなくなったセッションの解放）: 表示しない（`console.warn` だけ）。セッションを保持し直して、次の機会に解放する。アンマウントの後に届いた失敗は、セッションを指定しない停止を1回送る
- F-8: エンジンの停止の失敗。表示しない。フロントエンドは、エンジンを起動していない状態になる
- F-9: エンジンの起動の失敗。失敗の種類ごとに `warning` または `danger`（`ENGINE_START_FAILURE_NOTICES`）。通知のバー（`EngineFailureBridge`）。全部の種類に「設定を開く」を表示する。エンジンの出力は、画面に表示しないで、ログに出力する。起動が `SLOW_START_MS` を超えた場合は、`warning` の通知のバーを表示して、「起動を中止」を表示する（`docs/spec/screens/settings.md` の「エラーの表示」）
  - テスト: `engineFailureBridge.test.tsx` の「種類が分からない失敗は danger の帯を出す」「設定へ送る動作を必ず持たせる」「Rust から来た文言を画面に出さない」
- F-26: エンジンが標準入力を読み取らなくなった。検討のエンジンでは、`warning`。F-9 と同じ通知のバーに、「エンジンに指示を送信できません」を表示する。Rust は、`error` のログを出力して、そのエンジンへのその後の指示を全部拒否する
- F-39: 検討のエンジンを対局に貸した後に、検討のエンジンを起動し直せない。`danger`。F-9 と同じ通知のバーに、「エンジンが終了しました」を表示する。理由は、ログにだけ出力する
- F-41: エンジンの起動で、送らなかった値、または変更して送った値がある。`info`。通知のバー（`EngineStartWarningBridge`）。ボタンは「設定を開く」である。起動は失敗にしない（`docs/state-transitions/option-binding.md`）
  - テスト: `src/app/providers/bridges/__tests__/engineStartWarningBridge.test.tsx` の「送らなかった設定があれば、何を送らずどうなったかを info のトーストで伝える」
- F-29: 探索していない検討に停止を送る失敗。発生しない。停止の結果（`StopAnswer`）に、停止する対象がない場合の値はない
- F-30: 深さを指定した検討が、目標の深さに到達しない失敗。発生しない。検討は、終了条件を指定しない探索だけである

### プリセットとキーの割り当て

- F-5: プリセットの保存の失敗。失敗の種類ごとに `warning` または `danger`（`PRESETS_SAVE_NOTICES`）。通知のバー（`PresetsFileBridge`）。編集のダイアログは閉じないで、入力を残す（`docs/state-transitions/presets-file.md`）
  - テスト: `presetsFileBridge.test.tsx` の「保存の失敗の本文は、どれも変更を保存していないと言う」
- F-44: プリセットのファイルの読み込みで、ファイルを移動した、他の場所で変更された、読み込めない、読み取れないプリセットがある。結果の種類ごとに `info`、`warning`、`danger`（`presetsFileNotice.ts`）。ファイルを移動した結果は自動で閉じる通知、その他は通知のバーである
  - テスト: `presetsFileBridge.test.tsx` の「移したことは info のトーストで1回だけ伝える」「読めなかった件があれば件数を伝える」「読み込めなかったら読み直すボタンを持つ帯を出す」
- F-42: キーの割り当てのファイルを読み取れない、一部の項目を読み取れない、削除した操作の項目がある。項目ごとの種類（`keybindingsFileNotices`）。通知のバー（`KeybindingsFileBridge`）と、「キーの割り当て」のタブの中の `InlineNotice`（`docs/state-transitions/keybindings-file.md`）
  - テスト: `keybindingsFileBridge.test.tsx` の「起動のときに読めなければ、自分で消えない帯を「ファイルの場所を開く」付きで出す（AC-K28）」
- F-43: キーの割り当てのファイルに書き込めない。「初期値に戻す」の失敗は、`danger` の通知のバーである。その他の操作の失敗の表示は `docs/state-transitions/keybindings-file.md` に記載している

### ファイルツリーと棋譜を開く処理

- F-3: ファイルの操作（作成、名前の変更、削除、移動）の失敗。`fsErrorTier` が、失敗の種類ごとに `warning` または `danger` を返す。通知の仕組みを使用しない。ファイルツリーを残して、モーダル（`FileTreeErrorNotice`）で表示する。「もう一度読み込む」は、`warning` の場合だけ表示する（`docs/spec/screens/file-tree.md` の「失敗の通知」）
- F-14: 名前の変更と、フォルダの作成で、名前が不正である。通知の仕組みを使用しない。名前の入力欄の下に表示して、入力を残す（`docs/state-transitions/inline-name-editor.md`）
- F-31: 棋譜を盤に表示できない。`danger`（`kifuLoadFailureTier`）。モーダルの通知（`GameFileTreeBridge`）。ボタンは配置しない。押して復帰する操作がないためである。盤と指し手の一覧は、前の棋譜のままである。`dedupeKey` はパスである（`docs/spec/screens/app-layout.md` の「棋譜を盤に表示できなかった場合」）
  - テスト: `gameFileTreeBridge.test.tsx` の「盤に載せられなければ、どのファイルかを添えて出す」「押しても直らないので、動作は付けない」「同じ棋譜で重複をまとめる鍵を持つ」
- F-40: ワークスペースの監視を作成できない、監視がエラーを返した、監視のスレッドが停止した。`info`。通知のバー（`WorkspaceWatchBridge`）。設定の画面の「状態」と、局面検索のパネルにも表示する（`docs/spec/screens/file-tree.md` の「監視が動作していない場合」）
  - テスト: `workspaceWatchBridge.test.tsx` の「`lost` なら、外の変更がいつ出るかと、直し方を info のトーストで伝える」
- F-51: 棋譜検索で選択した棋譜を開けない。`danger`。棋譜検索の入力欄の下の文（`docs/spec/screens/file-search.md` の「エラーの表示」）
- F-52: 「テキストから取り込む」のタブに貼り付けたテキストを、棋譜として読み取れない。フォームの「読み取った内容」に表示する（`docs/spec/screens/create-file.md` の「「テキストから取り込む」のタブ」）
- F-53: 開始局面の作成で、規則に違反する配置がある。`danger`。盤の右の `InlineNotice`（`EditorNotice`）。同じ操作を繰り返しても解決しないので、`danger` にする。押して解決する操作がないので、ボタンは配置しない。「作成」は押せる（`docs/state-transitions/position-editor.md`）
- G-1: 棋譜を開けない。通知の仕組みを使用しない。モーダル（`KifuReadErrorDialog`）で表示する（`docs/spec/screens/file-tree.md` の「開けない棋譜」）
- G-2: 同じ名前のファイルがある。通知の仕組みを使用しない。ファイルツリーの操作はダイアログ（`FileConflictDialog`）で、棋譜の作成は名前の入力欄の下に表示して、名前を変更して続行できる

### 盤と指し手の一覧

- F-12a: 棋譜の保存の失敗（`persistIfPossible`）。通知の仕組みを使用しない。`state.error` に保持して、戻り値でも返す。表示するのは、コメントの保存の失敗（コメントの付箋の中）、変化の削除の失敗（確認のダイアログの中）、棋譜の情報の保存の失敗（`KifuHeaderDialog` の中）の3つである。指し手を追加した後の保存の失敗と、変化の入れ替えの後の保存の失敗は、戻り値を使用しないので、表示しない。コメントの付箋を閉じる操作を使用しないで付箋が閉じた後に、編集中のコメントを保存できなかった場合は、`danger` の通知のバーを表示して、「本文をコピー」を表示する（`docs/spec/screens/kifu-stream.md` の「エラーの表示」）。指し手の一覧の全体がアンマウントされた場合は、編集中のコメントの保存を実行しないで、通知もしない。自動で保存する前（入力の後の900ミリ秒以内）の本文は失われる
- F-12b: 棋譜の操作（指し手の追加、手の移動、変化の入れ替え、変化の削除、盤の選択）の失敗。表示しない。`state.error` に保持するが、読み取るコンポーネントがない。同じ操作を繰り返しても、結果は同じである（`docs/spec/screens/board.md` の「エラーの表示」）
- F-15: SFEN から指し手の表記への変換の失敗（`src/shared/lib/shogi/moveText.ts`）。表示しない（`console.warn` だけ）。表示は空になる
- F-18: コメントのエディタの内部のエラー（`LiveMarkdownNote`）。表示しない（`console.error` だけ）

### 課題局面

- F-10: 課題局面の一覧での、削除の失敗。通知の仕組みを使用しない。削除の確認の中に表示する。編集の失敗は、入力欄の上に表示する
- F-11: 課題局面のファイルの読み込みの失敗。通知の仕組みを使用しない。課題局面の一覧に、理由を表示する。一覧を開くまでは表示しない。ファイルは読み込めて、1件の `sfen` だけを読み取れない場合は、その課題局面の詳細の盤の位置に、`danger` の `InlineNotice` を表示する
- G-4: 課題局面を保存するパネルでの、保存と削除の失敗。通知の仕組みを使用しない。パネルの中に表示する（`docs/spec/screens/study-positions.md` の「エラーの表示」）

### 局面検索

- F-16: 検索の取り消し（`cancelSearch`）の失敗。`silent`。表示しない（`console.error` だけ）
- F-17: 局面検索がワークスペースを開く処理の失敗。走査の失敗は、索引の状態と警告で表示する（G-10）。`openError` を読み取るコンポーネントはない
- F-32: 局面検索のヒットを開けない。ファイルツリーを読み込めていない場合は `warning`、その他は `danger`。モーダルを閉じないで、一覧の上の `InlineNotice` に表示する（`docs/spec/screens/position-search.md` の「エラーの表示」）
- G-5: 検索の開始の失敗。通知の仕組みを使用しない。局面検索のパネルに表示する
- G-9: 1つの棋譜の読み取りの警告。通知の仕組みを使用しない。設定の画面の「状態」に、件数と、5件までを表示する（`IndexStatusSection`）
- G-10: 走査の失敗。通知の仕組みを使用しない。設定の画面の「状態」に「更新できていません」と表示する。次の走査まで残る
- G-11: 一部の場所を読み取れない。通知の仕組みを使用しない。設定の画面の「状態」に「一部を読めていません」と表示する。次の走査まで残る

### 定跡

- F-33: 定跡のファイルを開けない。`bookNoticeTier` が種類を返す。定跡のビューの中の `InlineNotice`。Rust が返す文は、利用者が次に実行する操作の文で終了する（`src-tauri/src/book/` の各モジュールのテストが、失敗の種類ごとに検査する。例は `an_io_error_keeps_its_kind_and_ends_with_something_the_user_can_do`、`a_failure_through_a_link_names_both_paths`）。表示は `docs/spec/screens/book-view.md` の「エラーの表示」に記載している
- F-34: 定跡を検索できない（ハンドルが閉じている、局面を SFEN として読み取れない）。F-33 と同じ `InlineNotice`
- F-35: 定跡の読み取りで、読み取らなかったフィールドがある。通知の仕組みを使用しない。定跡のビューの操作の行に「読めない欄」と数を表示して、ログに出力する
- F-36: 定跡の解放の異常終了。表示しない（`log::error!` だけ）。ハンドルは解放済みなので、失敗として返さない

### 対局

- F-19: 対局のイベントの発行の失敗。表示しない（ログだけ）。対局は停止しない。指し手の決定のイベントが届かない場合は、裁定が返らないので、`RULING_LIMIT` の後に終局する。終局の理由は「アプリの異常」になる（`docs/spec/features/game-play.md` の「裁定と終局の判定」）
- F-20: 対局中に、現在の時刻を取得できない。表示しない（`warn` のログだけ。`CLOCK_WARN_INTERVAL` で頻度を制限する）
- F-21: 探索の停止を確認できないまま、対局を閉じた。表示しない（`warn` のログだけ）。その対局のエンジンを終了させる
- F-22: 終局を `gameover` でエンジンに送れない。表示しない（`warn` のログだけ）
- F-23: エンジンの異常による終局。通知の仕組みを使用しない。対局のビューが、終局の理由を表示する（`docs/spec/features/game-play.md` の「終局の結果」）
- F-24: 対局を閉じられない。通知の仕組みを使用しない。対局を開始するパネルの中に、前の対局のエンジンを終了できなかったことを表示する。閉じる処理をもう一度呼び出して成功しうるのは、他の操作が対局を使用中であった場合だけである
- F-25: アプリの終了の時点で、エンジンを終了させられない。表示しない（ログだけ）。終了の操作の後、最大で `CLOSE_TIMEOUT` と `SWEEP_TIMEOUT` の合計の時間（`src-tauri/src/lib.rs`）、ウィンドウは応答しない
- F-27: 対局を開始できない。モーダルを開いている間は、通知の仕組みを使用しないで、モーダルの中に表示する。モーダルを閉じた後に拒否された場合は、`danger` の通知のバーを表示する（`docs/spec/features/game-play.md` の「開始できなかった場合」）。Rust が返す文のうち、起動の時間切れの文は、`TIMED_OUT` の文字列で開始する。時間切れは、設定を修正しても解決しない失敗であり、文の先頭で区別するためである。文の途中に一致する文字列があるかどうかでは判定しない（`src-tauri/tests/source_checks/timeout_marker.rs` の `every_timeout_carries_the_marker`）
  - テスト: `src/widgets/game-start/ui/__tests__/gameStartModal.test.tsx` の「閉じた後に断られたら、通知で理由と、残った棋譜のパスを知らせる」「閉じた後に記録先の棋譜を組めなかったら、通知で知らせる（F-27）」
- F-28: 投了と中断の拒否。`warning`。通知のバー（`PlayActions`）。拒否の理由が、対局が終局済みであること（`ALREADY_OVER`）の場合は、表示しない。対局のビューが結果を表示するためである（`docs/spec/features/game-play.md` の「対局の操作」）。Rust は、対局の操作の拒否を `warn` のログに出力して、操作と対局の組ごとに `REJECTION_WARN_INTERVAL` で頻度を制限する。この間隔は、イベントの発行の失敗のログの間隔（`EMIT_WARN_INTERVAL`）より短い。拒否は利用者の操作で発生するので、操作ごとの最初の拒否を記録するためである
- 対局を閉じる操作の拒否は、`Games` でログに出力しない。フロントエンドが短い間隔で呼び出すと、前のログが削除されるためである。間隔を制限した1行を、`log_rejection` が出力する
- 終局のイベント（`Over`）の発行の失敗は、間隔を制限しないで、`error` のログに出力する。他のイベントと異なり、後のイベントと監視では検出できないためである
- 対局の操作の拒否のログの行は、Tauri コマンドの名前で開始する（例: `submit_game_move rejected`）。操作の名前でログを検索できるようにするためである

### 設定の画面とウィンドウ

- F-13: フォルダをファイル管理ソフトで開けない（エンジンのフォルダ、`engines/`、設定のフォルダ、ファイルツリーの項目の場所）。`info`。自動で閉じる通知（`revealFailureNotice`）。`dedupeKey` はパスである
- F-37: 評価関数と定跡のフォルダを作成している間に、エンジンのフォルダを変更した。作成できた場合は `info`、作成できなかった場合は `warning`。自動で閉じる通知（`staleCreateNotice`）
- F-45: ウィンドウの操作の失敗（`useWindowActions`、`CloseGuard`）。閉じる操作は `danger` の通知のバー、最小化と最大化は `warning` の自動で閉じる通知である
- F-46: ファイルへの書き込みが完了する前に、ウィンドウを閉じる操作を実行した。`warning`。通知のバー（`CloseGuard`）。ウィンドウは閉じない（`docs/spec/screens/app-layout.md` の「ウィンドウを閉じる」）
- F-47: クリップボードにコピーできない。`info`。自動で閉じる通知（`useCopyText`）
- F-48: 公式サイトをブラウザで開けない。`info`。通知のバー。ボタンは「URL をコピー」である（`docs/spec/screens/settings.md` の「エラーの表示」）
- G-3: レンダー中のエラー。通知の仕組みを使用しない。エラーバウンダリが、エラーが発生した範囲だけを、代わりの表示にする（`docs/spec/screens/app-layout.md` の「代わりの表示と、復帰の操作」）
- G-6: エンジンの起動の失敗。F-9 と同じである
- G-7: エンジンのフォルダの読み取りの失敗。通知の仕組みを使用しない。「エンジン」のタブの節の中に表示する。読み込み直す操作がある
- G-8: アプリの更新の失敗。更新の通知（`UpdaterScreen`）が表示する。取得の失敗は `warning`、適用の失敗は `fatal` である（`docs/state-transitions/updater.md`）

## 通知の仕組みを使用する失敗

`notify` を呼び出すコードと、`InlineNotice` を配置するコンポーネントは、次のとおりである。追加した場合は、この一覧と「規則」に追加する。

- `AnalysisRefusalBridge`: F-2、F-4、F-6
- `EngineFailureBridge`: F-9、F-26、F-39
- `EngineStartWarningBridge`: F-41
- `PresetsFileBridge`: F-5、F-38、F-44
- `KeybindingsFileBridge` と `KeybindingsTab`: F-42、F-43
- `GameFileTreeBridge`: F-31
- `WorkspaceWatchBridge`: F-40
- `KifuCommentNote`: F-12a のうち、付箋が閉じた後の保存の失敗
- `useStartGame`（対局を開始するパネル）: F-27 のうち、モーダルを閉じた後の拒否と、F-49
- `PlayActions`: F-28
- `useEngineFiles`、`useEngineFilesIndex`、`useOpenKeybindingsFolder`、`RowMenu`: F-13
- `useEngineFiles`: F-37
- `useWindowActions` と `CloseGuard`: F-45、F-46
- `PositionDetail`（`InlineNotice` を配置する）: F-11 のうち、1件の `sfen` を読み取れない場合
- `useCopyText`: F-47
- `useOpenOfficialSite`: F-48
- `InlineNotice` を配置するコンポーネント: `MateSearchSection` と `DisplayTab`（F-50）、`FileSearchModal`（F-51）、`EditorNotice`（F-53）、`PositionSearchPanel`（F-32）、`BookView`（F-33、F-34）、`KeybindingsTab`（F-42）、`WorkspaceRootSection`（F-38）

失敗ではない結果を通知するコードは、2つある。`KeybindingsTab` は、「初期値に戻す」で他の操作から削除した割り当てを、`info` の自動で閉じる通知で表示する。`PresetsFileBridge` は、プリセットのファイルを移動したことを、`info` の自動で閉じる通知で表示する。

## 通知の仕組みを使用しない表示の場所

ID がある失敗を、通知の仕組みを使用しないで表示する場所は、次のとおりである。追加した場合は、この一覧に追加する。

- 起動の画面のメッセージ（`StartScreen`）: F-1、F-38 のうち、ワークスペースの選択の失敗
- ファイルの操作の失敗のモーダルと、ファイルツリーを読み込めない場合の、ファイルツリーの位置の表示（`FileTreeErrorNotice`）: F-3
- 棋譜を開けなかった場合のモーダル（`KifuReadErrorDialog`）: G-1
- 同じ名前のファイルのダイアログ（`FileConflictDialog`）: G-2
- 棋譜を作成する2つのフォームの中の表示（`KifuImportForm`、`EditorCreateForm`）。2つとも `NewKifuForm` が表示する
- 名前の入力欄の下の表示（`InlineNameEditor`）: F-14
- コメントの付箋の中の表示、変化の削除の確認のダイアログの中の表示、棋譜の情報のモーダルの中の表示（`KifuHeaderDialog`）: F-12a
- 検討のビューのエンジンの状態の表示: F-7 のうち、利用者が検討を中断した場合
- キーを記録する欄と、「すべて初期値に戻す」の確認のダイアログの中の表示（`RecordKeyRow`、`ResetAllDialog`）: F-43
- 課題局面を保存するパネルの中の表示（`OpenedStudyPositionSave`）: G-4
- 課題局面の一覧の中の表示（`StudyPositionsManager`）: F-10、F-11
- 局面検索のパネル（`PositionSearchNotes`、`PositionSearchHitList`）: G-5、F-40
- 設定の画面の「局面検索の索引」（`IndexStatusSection`）: G-9、G-10、G-11、F-40
- 「エンジン」のタブの節の中の表示（`FolderNextStep`、`EngineFolderSection`）: G-7
- 定跡のビューの操作の行（`BookControls`）: F-35
- 対局を開始するパネルの中の表示（`GameStartPanel`）: F-24、F-27
- 終局の結果（`GameResult`）: F-19、F-23
- 更新の通知（`UpdaterScreen`）: G-8
- エラーバウンダリの代わりの表示（`AppErrorBoundary`、`RootErrorFallback`）: G-3

ID がない失敗を表示する場所が、他に2つある。「エンジン」のタブ（`EngineTab`）は、プリセットの `state.error` を表示する。フォルダを選択する入力欄（`FolderField`）は、選択したフォルダを使用できない理由を、入力欄の下に表示する。

ファイルの失敗を表示する3つのコンポーネント（`KifuReadErrorDialog`、`FileTreeErrorNotice`、棋譜を作成する2つのフォームが使用する `NewKifuForm`）は、`src/entities/file-tree/ui/FsErrorView.tsx` を共有する。

## 利用者に表示していない失敗

次の14個は、ログまたはコンソールに出力するか、state に保持するだけである。

- フロントエンド: F-8、F-10、F-11、F-12b、F-15、F-16、F-17、F-18
- Rust: F-19、F-20、F-21、F-22、F-25、F-36

一部の場合だけを表示しない失敗は、次の3個である。

- F-4: 局面検索のイベントをリッスンできない場合
- F-7: アプリの処理が停止を送った場合
- F-12a: 指し手を追加した後の保存の失敗と、変化の入れ替えの後の保存の失敗

F-17 の走査の失敗は、G-10 として表示する。F-19 は、発行の失敗を表示しないで、裁定が返らない場合の終局だけを表示する。

この他に、ID がない失敗がある。

- 読み取れないサブフォルダは、通知なしで、ファイルツリーに表示しない（`docs/spec/screens/file-tree.md`）
- 詰み探索の失敗の表示は、`docs/state-transitions/mate-search.md` に記載している
- `console.error` または `console.warn` だけを出力する箇所の全部には、ID を付けていない。箇所は `git grep -n -E 'console\.(warn|error)\(' -- src` で列挙できる
- エンジンの定義にないオプションの値を送らなかった場合（`notDeclared`）は、ログだけに出力する。利用者が変更していない値でも起動のたびに発生するので、表示すると、同じ通知の他の警告が読まれなくなる

## エラーを保持する state

- スライスの `state.error` は、通知と別に保持する。`state.error` は、スライスの状態（例: 検討を続行できない）を表す。通知を閉じても、`state.error` は削除しない
- `state.error` を読み取るコードは、スライスごとに異なる
  - `file-tree` の `state.error`: ファイルツリー（`FileTree`）が読み取って、F-3 を表示する。`clearError` を呼び出すのは、このコンポーネントが使用する `useFailureRetry` だけである
  - `file-tree` の `kifuError`: `AppModalLayer` が読み取って、G-1 を表示する
  - `engine` の `state.error`: `EngineFailureBridge` が読み取って、F-9 を表示する
  - `analysis` の `state.error`: `AnalysisRefusalBridge` が読み取って、F-2、F-4、F-6 を表示する
  - `app-config` の `error`: `BootRoute` が読み取って、F-1 を表示する
  - `study-positions` の `error`: `StudyPositionsManager` が読み取って、F-11 を表示する
  - `search` の `openError`: 読み取るコンポーネントがない。ワークスペースを開き直すと `null` に戻る
- `file-tree` の `state.error` に保持する操作と、保持しない操作は、`docs/state-transitions/file-tree.md` に記載している

## 不変条件

1. 自動で閉じる通知には、ボタンがない。`banner` には、ボタンが1つ以上ある（`NotifyRequest` の型）
2. `silent` の通知は、表示しない（`notificationReducer`）
3. エンジンの起動の失敗の通知は、「設定を開く」を必ず表示する
   - テスト: `engineFailureBridge.test.tsx` の「設定へ送る動作を必ず持たせる」
4. Rust が返した英語の文を、エンジンの起動の失敗の通知に表示しない
   - テスト: `engineFailureBridge.test.tsx` の「Rust から来た文言を画面に出さない」

## 設計の判断

- 通知の種類を、失敗の重大さではなく、復帰に必要な操作で分類する。利用者が通知を読んだ後に実行する操作を、種類から判断できるようにするためである
- 失敗を表示する位置は、利用者が対処できる位置にする。コメントの保存の失敗を、コメントの付箋の中に表示する理由は、修正する入力から、利用者の視線を移動させないためである
- 索引の走査の失敗（F-17）を、起動の直後の通知にしない。検索する時点では通知が閉じていて、索引を更新できていない状態と、結果が0件の状態を、利用者が区別できないためである
- フォルダをファイル管理ソフトで開けない失敗（F-13）は、次の操作が必要でも `info` にする。復帰の操作が通知の外にあるためである。「選択…」は常に表示されていて、「engines/ を作成」は読み込み直した後に表示される
- 通知するコードの位置は、失敗が戻り値で返るかどうかで選択する。戻り値で返る失敗は、呼び出すコードが通知する（F-31 の `GameFileTreeBridge`）。この形式では、別のコードが同じ関数を呼び出す場合に、そのコードにも通知が必要になる。effect の中で発生して、戻り値を受け取るコードがない失敗は、state に保持して、1つのコンポーネントが通知する（F-9 の `EngineFailureBridge`）
- エラーバウンダリの数、位置、残る範囲は、`docs/spec/screens/app-layout.md` だけに記載する。2つの文書に記載すると、片方だけが修正されるためである
- F で開始する ID は、この文書だけが番号を付ける。状態遷移表の状態とイベントの ID は、表ごとの名前で、複数の表が同じ ID を別の意味で使用している。コードのコメントで、状態遷移表の ID を記載する場合は、どの表の ID かを記載する。1つの表の ID だけを使用するファイルは、モジュールのドキュメントコメントに表のパスを記載して、個別のコメントでは省略してよい。レビューの報告の指摘の番号は、この文書の ID と関係がない
- 失敗の処理を変更した場合は、同じ変更で、この文書の項目を変更する。項目は、推測ではなく、コードを読んだ結果で記載する
- 自動で閉じる時間は6秒だけにして、呼び出し側が変更できないようにする。同じ種類の通知が、画面ごとに異なる時間で閉じることを防ぐためである。6秒は、題名の1行と、本文の1行（40字前後）を読み終える時間として決定した。自動で閉じる通知の本文は、この長さにする
- `toast` は、`autoDismiss` を指定しない場合は、自動で閉じない。指定を忘れた失敗の通知を、利用者が見落とさないためである

## 次に実施する作業

### 作成済みのテストを確認する

- テストの記載がない規則ごとに、通知の種類または表示しないことを検査するテストを検索して、テストの名前、または「テストなし」を記載する。`notify` を呼び出すコンポーネントのテストは `src/app/providers/bridges/__tests__/` にある

### 決定する

- F-12a と F-12b: 指し手を追加した後の保存の失敗と、棋譜の操作の失敗を、利用者に表示するかどうかを決定する。推奨する選択肢は、指し手を追加した後の保存の失敗を、`danger` の通知のバーで表示することである。現在は、保存できていないことを、利用者が確認できない
- F-7 と F-8: アプリの処理が送った検討の停止の失敗と、エンジンの停止の失敗を、利用者に表示するかどうかを決定する。エンジンのプロセスが残る可能性がある
- 通知するコードの位置（呼び出すコードが通知するか、state を読み取る1つのコンポーネントが通知するか）を、1つの形式に統一するかどうかを決定する。決定済みであるのは、`state.error` をスライスごとに残すことと、通知を閉じても `state.error` を削除しないことだけである
