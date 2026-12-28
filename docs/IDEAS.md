# 着手しない事柄

6週間以内に着手しない事柄を、1項目ずつ記録する。Issue を作成するのは、6週間以内に着手すると決定した時点である（`docs/OPERATING-MODEL.md` の「着手の規則」）。

- 項目には、対象のファイルまたは識別子と、着手する場合に決定が必要な事柄を記載する
- 着手した項目と、不要になった項目は削除する
- 項目の末尾の括弧の中の Issue の番号は、この文書に移動する前の Issue の番号である。着手する場合は、その Issue を開いた状態に戻す。文の途中の Issue の番号は、関係する作業の Issue の番号である。Issue の現在の状態は、この文書の作成では確認していない
- 最後の節の項目は、記載した問題が現在も発生するかどうかを、この文書の作成では確認していない

## 機能

- 局面に検討の結果を対応させて保存する機能。必要な作業は、Rust の読み込みと保存、フロントエンドからの自動の書き込み、棋譜の指し手の一覧での検討済みの表示、保存したデータが増加した場合の方針の決定である。現在の設計は検討の結果を保存しない（Issue 86番から89番）
- 保存した検討の結果を、JSON と CSV で読み込む機能と、出力する機能。検討の結果の保存が必要である（Issue 102番）
- 定跡の形式の追加。読み取れる形式はやねうら王の `.db` と `.ybb` である。Apery の `.bin` と ShogiGUI の `.sbk` を読み取る処理は、依存しているライブラリ（oxshogi-book 0.3.0）にあり、このリポジトリは使用していない。拡張子の一覧が3か所で異なる。`src-tauri/src/ai_library/profile.rs` の `BOOK_EXTENSIONS` は `db` と `ybb` で、`src-tauri/src/book/types.rs` と `src/shared/api/picker/pickBookFile.ts` は `db`、`bin`、`sbk`、`ybb` である（Issue 103番、104番）
- 棋譜の指し手に、利用者が重要と判断した箇所のマークを付ける機能。課題局面とは別の機能である。注釈の機能の設計を決定するまで着手しない（`docs/OPEN-QUESTIONS.md` の「注釈の機能の設計」。Issue 118番）
- 手順が異なって同じ局面になる合流を、棋譜の中で扱う機能。KIF、KI2、CSA は合流を保持しない。局面検索は局面から作成したキー（`PositionKey`）で照合するので、手順に関係なく同じ局面を検索できる。棋譜の中の構造だけが木である（`docs/OPEN-QUESTIONS.md` の「棋譜の中の変化の構造」）
- 開いている棋譜を ShogiHome で開く操作
- 棋譜をブログの記事向けに出力する機能
- 棋譜検索を開くボタンをサイドバーに追加する。現在はキーの操作と macOS のメニューだけで開く（`docs/spec/screens/file-search.md`）
- 左七枚落ちと右七枚落ち（JKF の `7_L` と `7_R`）の棋譜は、棋譜の情報の手合割に「この棋譜の局面」と表示される。`src/entities/kifu/model/handicap.ts` の `HANDICAP_PRESETS` に定義がないためである
- やねうら王は `BookFile` の名前に `-000`、`-001` を付けた定跡を、本体の定跡より先に検索する。同じフォルダに配置すると、エンジンが指す手と、定跡のビューが表示する手が一致しない。1つの定跡としてまとめて表示するかどうかを決定する
- 選択の入力欄（`src/shared/ui/Form/Select.tsx` の `Select`）の一覧は、キーで操作できない。処理するキーは Tab キー（一覧を閉じる）だけである。上下の矢印のキーで選択肢を移動する操作と、Enter キーで決定する操作を追加する
- 終局のモーダルに、終局の後の操作（検討を開始する操作、もう一度対局する操作）を追加する。現在のボタンは「閉じる」だけである（`docs/spec/features/game-play.md` の「終局のモーダル」）。判断した時点（2026-12-11）の調査では、ShogiHome は閉じる操作だけで、Lichess は、もう一度対局する操作、新しい相手と対局する操作、棋譜解析を開く操作を表示していた

## フロントエンドの構造

- `entities/` のスライスのうち、`ai-library`、`kifu`、`position`、`study-positions` の4つに、公開する名前を定義する `index.ts` がない。`index.ts` があるスライスだけを対象にする検査（`src/__tests__/sliceBarrels.test.ts`）は、この4つを検査しない（Issue 370番）
- `entities/ai-library` は、`features/settings` が `api/` と `lib/` のファイルを直接読み込んでいる。選択肢は2つである。`api/` を `index.ts` で公開する方法と、`api/` を公開しないで、呼び出し側が型を保持する方法である
- `ModalType`（`src/shared/lib/router/useURLParams.ts`）が、上のレイヤーのモーダルの一覧を保持している
- 局面または位置を識別するキーが、機能ごとに異なる。局面検索は `PositionKey`、棋譜の中の位置は `tesuuPointer`、定跡は `oxshogi_book` の `BookKey` を使用する。変更する場合は、一度に統一する
- 局面検索の1回の検索を表す単位（リクエストの ID、重複するリクエストの除外、取り下げ）が、`entities/search` ではなく`src/features/position-search/model/useSearchSession.ts` にある
- `AnalysisResult` を、`entities/game-session` と `entities/mate-search` が、同じレイヤーの `entities/engine` から読み込んでいる（Issue 378番）
- パスの末尾の名前と、親のフォルダを取得する処理が、`src/entities/book/lib/recents.ts`、`src/features/file-conflict/ui/ConflictMeta.tsx`、`src/widgets/file-tree/lib/dnd.ts`、`src/features/file-search/ui/FileSearchRow.tsx` に、別々に記載されている。`src/shared/lib/path.ts` に集約する（Issue 216番）
- クラスの名前を連結する関数 `cx`（`src/features/settings/lib/cx.ts`）を、`shared/lib` に移動する（Issue 498番）
- 定跡のファイルを選択する関数 `pickBookFile` を、`shared/api/picker/` から `entities/book` に移動する。移動すると、定跡の拡張子の一覧を、受け付ける拡張子を決定する Rust の実装（`src-tauri/src/book/types.rs`）と照合する検査を作成できる
- `fileLabel`（`src/features/settings/lib/fileChoices.ts`）が、エンジンのフォルダの中のファイルの配置に依存している。配置を変更すると、表示だけが変化して、エラーにならない。`entities/engine` に移動する（Issue 216番）
- エンジンのフォルダの画面（`src/features/settings/model/useAiLibrary.ts`）が、設定の `ai_root` を state に複製していて、値を保持する場所が2つある（Issue 461番）
- 評価関数の優先順位の規則が、`src/features/settings/lib/autofillPreset.ts` と `src/features/settings/lib/fileChoices.ts` の2か所にある
- 保存するプリセットの形式の定義が、`src/features/settings/lib/presetPatch.ts` の `presetPatchOf` と、`src/entities/engine-presets/lib/normalize.ts` の `normalizeOnePreset` の2か所にある
- 判定の関数 `isPresetConfigured` と `bookInUse` が、型のファイル（`src/entities/engine-presets/model/types.ts`）にある
- プリセットのフィールドの名前が内容と一致していない。`bookEnabled` は検討と定跡のビューの両方で定跡を使用するかどうかを保持する。`evalFilePath` にはフォルダのパスも入る
- プリセットの `id` が重複している場合、読み込みで ID を付け直して、次の保存でそのまま書き込む（`src/entities/engine-presets/lib/normalize.ts`）。設定の `last_preset_id` などの参照が無効になる
- `EngineAction` という名前が型（`src/entities/engine/model/types.ts`）と、コンポーネント（`src/widgets/analysis-pane/ui/EngineAction.tsx`）の両方にある
- `startAnalysis` と `stopAnalysis` という名前が、Tauri コマンドを呼び出す関数（`src/entities/analysis/api/tauri.ts`）と、Context の操作（`src/entities/analysis/model/provider.tsx`）の両方にある
- TypeScript の `StartRefusal`（`src/entities/game-session/model/types.ts`）は、対局の開始の拒否を指す。Rust の `StartRefusal` は検討の開始の拒否を指す。TypeScript の名前を `GameStartRefusal` に変更する
- TypeScript が USI のオプションの名前を記載している（`src/features/settings/lib/optionRows.ts`、`src/features/settings/ui/engine-tab/PresetRow.tsx`、`src/entities/engine-presets/model/multiPv.ts`）。プリセットの一覧の見出しの `Threads` と `Hash`（`src/features/settings/ui/tabs/EngineTab.tsx`）も英語である
- 画面に、英語の文言を表示している。新しいプリセットの名前の `New Preset` と `(copy)`（`src/entities/engine-presets/model/provider.tsx`）、局面検索で索引がパスを返さない行の `path unknown`（`src/features/position-search/ui/VirtualHitRow.tsx`）である。`path unknown` を拒否の文「この棋譜の場所が分かりません」に統一するかどうかを決定する
- 同じ対象を、「検討の決まり」（`src/app/providers/bridges/startWarningNotice.ts`）と「検討の方針」（`src/features/settings/lib/fitNote.ts`）の2つの語で表示している
- 候補手の数の入力欄（`src/features/settings/ui/engine-preset-dialog/sections/AnalysisSection.tsx`）が、値を範囲に収める関数 `fitSpin` を使用していない
- エンジンの通知の「設定を開く」（`src/app/providers/bridges/useEngineSettingsAction.ts`）が、`useOpenSettings` を使用していない
- 貼り付けた棋譜を、キーの入力ごとに構文解析している（`src/features/create-file/model/useKifuImportDraft.ts`）。直前に読み取ったテキストと同じ場合に、読み取りを省略する方法がある
- `Board`（`src/widgets/game-board/ui/Board.tsx`）の、読み込みの途中の表示を返す分岐には到達しない。`AppLayout` が、局面がある場合だけ `Board` を描画するためである
- `src/widgets/file-tree/ui/TreeNodeActions.tsx` の `isDirectory` は、常に真である
- `src/entities/kifu/lib/applyMoveWithBranch.ts` の `usedExisting` と `createdNew` は、テストだけが読み取る
- `src/entities/position/ui/PieceImage.tsx` の `kind` の型は `string` である。呼び出し側は全部、`Kind` の値を渡す。型を `Kind` に変更する場合は、`isKnownKind` の検査と、`src/entities/position/ui/__tests__/PieceImage.test.tsx` の3つのテストを残すかどうかを決定する
- `src/entities/game/model/provider.tsx` の `edit` の `forceCommit` は、結果を変化させない。削除するかどうかを `src/entities/kifu/lib/applyMoveWithBranch.ts` の `applyMoveWithBranch` の仕様と一緒に決定する
- `src/widgets/kifu-stream/ui/KifuForkMenu.tsx` の `normalizeSelected` と、`src/widgets/kifu-stream/ui/KifuStreamList.tsx` の `menuEl` の判定は、削除しても結果が変化しない
- `src/features/kifu-comment-note/lib/faceKey.ts` の `faceKey` は、`forkPointers` を正規化しないでキーに含める。呼び出し側を追加する場合は、正規化を追加する
- 定跡のビューの「開くのを中止」（`src/widgets/book-view/ui/BookControls.tsx`）は、定跡を開き直している途中で押すと、開いていた定跡も閉じる。中止で以前の定跡に戻すか、ボタンの名前を「閉じる」にするかを決定する
- `src/entities/game-session/model/provider.tsx` の `start` は、対局を終了する呼び出し（`closeGame`）の拒否を処理しない
- 位置を計算する effect で、依存配列の検査（`react-hooks/exhaustive-deps`）を4か所で無効にしている（`src/widgets/kifu-stream/ui/KifuForkMenu.tsx`、`src/widgets/kifu-stream/ui/useBesidePlacement.ts`）。`useEffectEvent` を使用すると、無効にする必要がなくなる。その場合は、リサイズとスクロールで読み取る値が、リッスンを開始した時点の値から最新の値に変化する
- 読み筋の表記を作成する `formatMoveSequence`（`src/shared/lib/shogi/moveText.ts`）を、oxshogi の `formatUSIPVMoves` の1回の呼び出しに変更する。読み取れない手がある場合の結果が同じであることを、テストで比較する
- `RootErrorFallback`（`src/app/RootErrorFallback.tsx`）が、`lucide-react` のアイコンを読み込んでいる。このライブラリが原因のエラーでは、この画面も表示できない

## Rust の構造

- Tauri コマンドの `open_project`（`src-tauri/src/search/commands.rs`）に、コマンドの処理、索引の処理、入出力が同居している
- `src-tauri/src/storage/mod.rs` が、`pub use` で再公開していて、関数も定義している。`mod.rs` にモジュールの宣言だけを記載する規則（`docs/rules/rust.md`）の検査の対象は、`engine/` だけである
- `commands` のレイヤーの外に、Tauri コマンドが1つある（`src-tauri/src/app_menu.rs` の `update_app_menu`）。配置を変更するか、規則に例外を記載するかを決定する
- 公開する項目にドキュメントコメントを記載する規則と、可視性を最小にする規則を、自動検査にする。`missing_docs` と `unreachable_pub` は設定していない（Issue 392番）
- `src-tauri/src/engine/protocol.rs`（2089行）と `src-tauri/src/search/read/kifu_reader.rs`（2123行）を、責務で分割する。行数では分割しない（Issue 393番）
- TypeScript の呼び出し側がない Tauri コマンドがある。`convert_jkf_to_format`、`normalize_jkf`、`save_kifu_file` である
- 棋譜を保存する `write_kifu_to_file` は、失敗を `FsError` ではない英語の文字列で返す。保存の失敗を `FsError` に変更するときに、呼び出し側がない `save_kifu_file` を使用するか、削除するかを決定する
- 設定を書き込む Tauri コマンド（`save_config` など）と `load_keybindings` は、メインスレッドで実行している（`src-tauri/tests/source_checks/commands_are_async.rs` の `ON_THE_MAIN_THREAD`）。書き込む対象ごとに順番に実行する構造にしてから、メインスレッドの外に移動する
- `GameManager`（`src-tauri/src/engine/game/manager.rs`）と `EngineRegistry`（`src-tauri/src/engine/registry.rs`）は、どちらも ID で検索する一覧であるが、名前の語が異なる
- `src-tauri/src/engine/commands/game.rs` に、拒否をログに記録する処理（`rejection_line`）と、ログの target の直接の記載がある。判断を記載しないレイヤーなので、`game` の中に移動する
- 対局の設定の検査が `src-tauri/src/engine/game/input.rs` の `validate_settings` と、`src-tauri/src/engine/game/types.rs` の `validate` に分かれている
- `src-tauri/src/engine/commands/probe.rs` が、検討の固定値を渡す方針を決定している（`analysis_fixed_values`）
- 検討を停止する Tauri コマンドの引数 `by`（`src-tauri/src/engine/commands/analysis.rs`）を、任意の文字列で受け取る。serde の列挙型にして、定義していない値を拒否する
- 対局の失敗の文に、USI の語が含まれたまま、フロントエンドに渡される（`src-tauri/src/engine/game/session.rs` の `engine returned an unusable bestmove` など）。故障の種類を型にする
- `Player` の `ponderhit`（`src-tauri/src/engine/game/session.rs`）は、探索の状態と別のフィールドであり、探索を停止した後も、以前の値が残る。探索の状態の型に保持させると、型で防止できる
- 起動の失敗の分類（`src-tauri/src/engine/start_failure.rs`）は、実行ファイルの検査の結果のうち、`Quarantined` だけを使用する。実行の権限がないファイル、別の OS 向けのファイル、読み取れないファイルは `SpawnFailed` になり、画面は候補の一覧と異なる語で説明する
- `EngineOption` の `current_value`（`src-tauri/src/engine/types.rs`）は、常に `None` である。TypeScript も読み取らない。削除するかどうかを `EngineInfo` を受け渡す形式と一緒に決定する
- `BookChoice` の `use_in_analysis`（`src-tauri/src/engine/types.rs`）を、検討に限定しない名前に変更する。対局もこのフィールドで、定跡を使用するかどうかを判定しているためである（Issue 838番の変更）
- `create_ai_profile_dirs`（`src-tauri/src/ai_library/commands.rs`）は、エンジンのフォルダが存在しない場合も `invalid_path` を返す。`not_found` と分けると、画面の文が変化する
- `BlobStore` の `delete`（`src-tauri/src/storage/mod.rs`）は、テストだけが呼び出す。索引の復元がバージョンの違いで失敗した場合に、以前のデータを削除するかどうかを、索引のキャッシュを次に変更するときに決定する。削除しない場合は、トレイトから削除する
- `src-tauri/src/storage/disk.rs` の `load` は、本体のファイルがないと判定した後に、バックアップの存在を確認する。その間に書き込みが完了すると、本体に値があるのに、ないと返す可能性がある
- WebView2 のブラウザのキー（F5、Ctrl+R、Ctrl+F）を無効にする処理（`src-tauri/src/browser_keys.rs`）を、Tauri のウィンドウの設定 `browserAcceleratorKeys` に変更する。変更すると、`unsafe` の呼び出しと、Windows だけの依存（`webview2-com`、`windows-core`）が不要になる
- SFEN の検査（`src-tauri/src/book/sfen/key.rs`）と、局面を作成する処理を、oxshogi 0.3.0 の関数（`Position::parse_sfen`、`jkfPresetToSFEN`、`positionToSFEN`、`pieceTypeToStringForBoard`）に変更する。変更するまで、定跡の失敗の文を維持するために、現在の SFEN の検査を残す。局面検索の SFEN を読み取れない場合の理由は、現在は3種類である（`src-tauri/src/search/position/position_key.rs` の `SfenParseError`）。移行を決定した時点の記録では、移行の前は9種類だった。変更する場合は、理由を元の種類に戻す
- KIF と KI2 の局面図を、oxshogi が出力する形式に変更する。変更すると、`src-tauri/src/kifu/export.rs` の `with_converter_board_lines` を削除できる

## 設定ファイルとエンジンのオプション

- `atomic_write` の一時ファイルの名前が固定である（`src-tauri/crates/fs/src/write.rs`）。同じファイルに2つの処理が同時に書き込むと、同じ一時ファイルを上書きする
- 読み取れない設定ファイルをバックアップする仕組みが、2つある。`app.json` のバックアップの名前は `app.json.broken` で、2回目からは `app.json.broken.1` のように番号を追加する。判定は TypeScript が実行する（`src-tauri/crates/settings/src/app.rs`）。プリセットのバックアップの名前は `engine_presets.unreadable-<時刻>.json` で、判定は Rust が実行する（`src-tauri/crates/settings/src/presets.rs`）。`app.json` のバックアップは、番号が99に到達すると、存在を確認しないで上書きする
- `EvalDir` または `Eval_Dir` のオプションを定義するエンジンには、評価関数のファイルの親のフォルダだけを送る（`src-tauri/src/engine/binding.rs`）。フォルダに評価関数が2つある場合、エンジンは既定の名前のファイルを読み込み、利用者が選択したファイルを読み込まない
- プリセットを編集するダイアログを閉じても、エンジンの情報の取得（`probe_engine`）は中止されない。取得を中止する Tauri コマンドはない。ダイアログを開くたびに取得するので、応答しないドライブでは、処理が残る可能性がある

## 索引と局面検索

- 索引の状態の列挙型 `IndexState` が、`src-tauri/src/search/store/snapshot.rs` と `src-tauri/src/search/types.rs` の2つにあり、変換の処理がない。値を追加するときに一方だけを変更すると、画面の状態だけが旧い値になる。索引の状態を追加するときに、1つにまとめる（Issue 400番）
- 索引のベンチマーク（`src-tauri/benches/search_bench.rs`）は、利用者のフォルダを対象にしていて、1回の測定の変動より小さい変化を判別できない。索引の速度の作業を開始するときに、繰り返しの測定と、アプリが索引を作成するときと同じ関数を呼び出す測定を追加する（Issue 402番）
- `IndexedFile`（`src-tauri/src/search/index/index_builder.rs`）と `FileBuild`（`src-tauri/src/search/index/file_build.rs`）の名前が、内容と一致していない。`src-tauri/src/search/` を整理するときに、1つの PR で修正する（Issue 409番）
- 索引を復元する関数 `decode_all`（`src-tauri/src/search/cache/format.rs`）が、200行を超えている。復元の形式を変更するときに、節ごとの関数に分割する（Issue 411番）

## SCSS とデザインシステム

- メディアクエリのブレークポイントが、固定値で分散している（幅は 1150px、920px、760px、640px、高さは 800px、720px）。共有の定義が `src/index.scss` になく、スケールの検査（`src/__tests__/scssScale.ts`）も `@media` の条件を対象外にしている
- `.tsx` のインラインの `style` の固定値を、どの検査も数えていない。スケールの検査とコントラストの検査の対象は、`.scss` だけである
- `features` と `widgets` のレイヤーの SCSS が、`shared/ui` のコンポーネントの内部のクラスを、セレクターで指定している。Form のクラスを指定しているのは `KifuImportForm.scss`、`SfenKifuCreateModal.scss`、`PositionEditor.scss`、`KifuHeaderModal.scss`、`GameStartModal.scss` で、通知のクラスを指定しているのは `FileSearchModal.scss` である。コンポーネントの DOM の構造を変更すると、これらの画面のレイアウトが、検査で検出されないで変化する
- ホバーの表示（背景の色、下線、カーソル）が、それぞれ何を意味するかを、デザインシステムの `design-system/design_system/patterns/` に記載する
- `:disabled` の不透明度は 0.45 に統一済みであるが、トークンがなく、件数の上限の検査もない
- `z-index` の宣言のうち、20件が数値を直接指定している。トークンに変更する（Issue 229番）
- SCSS の `@use` の記載が `src/pages/AppLayout.scss` と `src/widgets/game-board/ui/Square.scss` の2件で、他のファイルと異なる。スケールの検査の `BASELINE`（`src/__tests__/scssScaleCounts.test.ts`）は0になっていない（Issue 160番）
- `src/widgets/file-tree/ui/NodeBox.scss` の `TODO(#246)` が、close 済みの Issue を参照している。ファイルツリーの行を変更するときに修正する（Issue 470番）
- デザインシステムへの移行の計画のうち、ウィンドウを小さくした場合のレイアウトが完了していない。完了の条件は、デザインシステムの `patterns/` にレイアウトのパターンがあることと、`docs/spec/screens/app-layout.md` が幅ごとの動作を記載していることである（`docs/OPEN-QUESTIONS.md` の「ウィンドウを小さくした場合のレイアウト」）

## テストと自動検査

- `AsyncResult` の戻り値を使用していない呼び出しを検出するテスト（`src/__tests__/asyncResultUse.test.ts`）は、`await a.b.c(` のように、プロパティが2階層以上の呼び出しを検出しない
- `scanning::` を使用するファイルは、区切りの文字を独自に処理していても、検査で検出できない（`src-tauri/tests/source_checks/scanning.rs`。Issue 417番）
- 判定の関数に、cargo-mutants を適用する。設定はない（Issue 332番）
- `public/` に、どこからも参照されていない画像が2つある（`public/kaya.jpg`、`public/駒箱.jpg`）。使用していないコードの検査（`knip.json`）の対象は `src/` だけなので、検出されない
- oxshogi への移行の後に、移行のための設定とテストが残っている。移行の手順は、次の2つの条件を定めていた。移行を含むリリースは `v0.5.0` から作成されている。Issue 885番（移行の前のライブラリを依存関係から削除する作業）の状態は、この文書の作成では確認していない
  - 最後の移行が `main` にマージされて、Issue 885番を閉じた後に削除するもの: `.github/workflows/ci.yml` の `on.push.branches` の `migration/**` と、`CONTRIBUTING.md` の「移行用のブランチ」の節。この節は、`CONTRIBUTING.md` では、今後の大きい変更にも適用する例外の手順として記載している。削除するか、残すかは、決定していない
  - 最後の移行を含む通常のリリースを1回作成した後に削除するもの（Issue 885番の範囲）: 移行の前のライブラリ（`tsshogi`、`shogi_kifu_converter_obsshogi`）で、新しいバージョンが保存した棋譜を読み取るテスト（`src/entities/kifu/api/__tests__/previousReaderOpensSaved.check.test.ts` と、`src-tauri/src/kifu/convert.rs` の `previous_version_reads`）
  - テストを削除しても、2つの依存関係は削除できない。`tsshogi` は `src/__tests__/tsshogiCsaPatterns.test.ts` が、`shogi_kifu_converter_obsshogi` は `src-tauri/examples/save_drift.rs` が使用している。依存関係を削除する場合は、この2つの扱いも決定する。`shogi_core` は、局面のハッシュの添字を比較するテスト（`src-tauri/src/search/position/zobrist.rs`）だけが使用している

## 公開するリポジトリと文書

- 手元でビルドするために必要なソフトウェアの記載が不足している。Tauri の Linux の依存（`libwebkit2gtk-4.1-dev` など）の記載は、`.github/workflows/` のワークフローにだけある
- `package.json` に `license` のフィールドがない
- `CODE_OF_CONDUCT.md` に、報告の連絡先がない。公開の Issue で報告させると、報告者を公開しないという記載と一致しない。`SECURITY.md` の連絡先を使用できる
- `docs/` に索引の文書がない
- コミットメッセージの trailer を採用する案がある。以前の変更が原因の不具合を修正する場合は `Fixes:` に、原因のコミットの短縮したハッシュと件名を記載する。Issue に対応する場合は `Closes:` または `Refs:` に、Issue の番号を記載する。現在のコミットの規則（`docs/rules/commits.md`）に、trailer の記載はない
- リリースノートの見出しを `Added`、`Changed`、`Fixed`、`Removed` にして、互換性がない変更を先頭に配置する案がある。現在は `CHANGELOG.md` がなく、GitHub のリリースノートを人が記載している（`docs/RELEASE.md`）

## 現在の状態を確認していない事柄

次の項目は過去のレビューまたは整理で記録された。この文書の作成では、アプリの起動、検証のコマンドの実行、処理の順序の確認をしていない。着手する前に、現在も発生するかどうかを確認する。

- symlink の名前の拡張子と、リンク先の拡張子が異なる場合、保存の処理がリンクの名前の形式の内容を、リンク先に書き込む。開く処理もリンクの名前の形式で読み取る
- 索引がファイルの監視から変更を受信できない場合（`src-tauri/src/search/project_manager.rs` の `start_ingest`）、ログにだけ出力して、画面の監視の表示が変化しない
- 索引のキャッシュの、以前の保存場所のファイルが削除されない。以前のバージョンから更新した環境にだけ残る。キャッシュの保存場所またはバージョンを次に変更するときに、以前のファイルの扱いを決定する（Issue 427番）
- 棋譜の警告（`src-tauri/src/search/announce.rs`）が、索引の世代を確認しないで出力されて、ワークスペースを変更した直後に、以前のワークスペースのパスが表示される
- 定跡の `lookup`（`src-tauri/src/book/reader.rs`）が、候補手の全部を複製して、手順の探索が先頭の1手だけを使用する
- 定跡を開いている間に WebView が作成し直されると、定跡のハンドルが、次の読み込みまで残る（`src-tauri/src/book/commands.rs`）
- 手順の探索の失敗の処理（`src/entities/book/model/provider.tsx`）が、`invalid_handle` を、検索の分岐でだけ処理している
- `DNN_Model` と `EvalDir` の両方を定義するエンジンで、評価関数を読み込めるかどうか。実機のオプションの定義を取得していない
- エンジンの起動の失敗の通知が、その通知から開いた設定のモーダルに重なる。推測であり、実際のアプリで重なりを確認してから修正する（Issue 534番）
- エンジンの競合の状態を、順序を指定して再現するテストを作成できない。エンジンの子プロセスを差し替えられる構造にするときに着手する（Issue 360番）
- エンジンの起動を待機する future をドロップすると、プロセスが起動中の一覧に残り、`shutdown_all` まで終了しない（`src-tauri/src/engine/registry.rs` の `spawn_cancellable`）
- エンジンの起動の中止の判定と文言が、`src/entities/engine/lib/notReadyReason.ts`、`src/entities/analysis/lib/engineStatus.ts`、`src/widgets/analysis-pane/ui/EngineAction.tsx` に分かれている
- `engineKey` という名前が、2種類の値を指している（`src/entities/analysis/lib/candidateCacheKey.ts`）
- 対局の拒否を表記する方法が2通りある。対局を終了する呼び出し（`src-tauri/src/engine/game/session.rs` の `finish`）で、同じ形式の記載を繰り返している。拒否の `Display` の表記は、TypeScript が拒否の分類に使用しているので変更しない
- `src/entities/analysis/model/provider.tsx` と `src/features/kifu-comment-note/ui/KifuCommentNote.tsx` で、ref の宣言が effect の後ろまたは間に分散している
- 対局を終了する呼び出しが拒否された場合に、再び呼び出す処理がない（`src/entities/game-session/model/provider.tsx` の `retireEngines`）
- 検討の Provider のテストが実際の時間で待機して、検証の時間を延長している。検証の時間が作業の支障になった場合に着手する（Issue 212番）
- 負荷が高い場合に、検証が `entities/analysis` のタイマーの未処理のエラーで失敗する。2026-09-07 に3回発生した。もう一度発生した場合に着手する（Issue 464番）
- 検討の自動の再開がレンダーの途中で ref に書き込んだ関数で動作する（`src/entities/analysis/model/provider.tsx`）。検討の自動の再開を Provider の外に移動する作業（Issue 489番）で、一緒に修正する（Issue 471番）
- エンジンが局面に追従するのを待機する処理が、検討の Provider に2つある。検討の自動の再開を Provider の外に移動する作業（Issue 489番）で、1つにする（Issue 473番）
- `import type` だけの循環を、lint の規則 `import-x/no-cycle` が検出しない（Issue 499番）
- ソースコードを検査するテストが保持している、対象のファイルの数の下限（例: `src/__tests__/colorTruthiness.test.ts` の `MIN_FILES`）が、実際の数より小さい
- `src-tauri/src/search/` のドキュメントコメントで、「節」と「段」が複数の意味で使用されている（Issue 408番）
- 棋譜を保存すると、KIF では変化がある手の後ろの `+` がなくなり、KI2 では指し手の間の空白が1つになる
- オンの状態の表現が、クラス、`aria-pressed`、アイコンの差し替えの3通りに分かれている。盤の向きを切り替えるボタンは後手を手前に表示している間も、通常の状態と同じ外観である
- サイドバーの境界の表示が2か所で、別の固定値で指定されている
- デザインシステムへの移行の計画のうち、画面ごとの外観の見直しが、どの画面まで完了したか
- 保存した値の読み込みが完了する前に、更新の確認を実行すると、スキップしたバージョンの記録が失われる（`src/entities/updater/model/provider.tsx` の `persist`）
- フォルダを選択するダイアログの前に読み取った設定を、ダイアログを閉じた後に書き込むので、その間の書き込みが失われる（`src/entities/app-config/api/directories.ts` の `chooseDirectory`）
- 設定の画面の更新の節（`src/features/settings/ui/workspace-tab/AppUpdateSection.tsx`）で、更新の取得を開始した後も、開始する前の案内の文が残る。状態が変化した場合に、文を削除するかどうかを決定する
- エンジンのフォルダの画面で、走査と作成はパスの前後の空白を除外して、開く操作とコピーは除外しない（`src/features/settings/model/useAiLibrary.ts`）
- プリセットを編集するダイアログで、一部の行だけを初期値に戻した場合も、変更した値の一覧を全部削除する（`src/features/settings/model/presetDialogReducer.ts` の `optionsCleared`）。初期値に戻した名前の行だけを、一覧から削除するかどうかを決定する
- エンジンのフォルダの作成が失敗した後に、走査が成功すると、失敗の文が削除される（`src/features/settings/model/useAiRootIndex.ts` の `createEnginesDir`）
- フォルダへの symlink を、リンク先のフォルダの中に移動する操作を、移動元の中への移動として拒否する（`src-tauri/crates/fs/src/path.rs` の `is_move_into_itself`）。再現していない。拒否が望ましいかどうかを、ファイルツリーの symlink の表示と一緒に決定する
- Tauri コマンドの本体が `AppHandle` を受け取るので、クレートのテストから呼び出せない。ワークスペースの外への書き込みを拒否する検査を削除しても、テストが失敗しない箇所がある（`rename_directory`、`create_kifu_file`）
- 整理（`/tidy-code`）を実施していない Rust の範囲がある。対局（`src-tauri/src/engine/game` と `src-tauri/src/engine/commands/game.rs`）、検討とエンジンの情報の取得（`src-tauri/src/engine` の `analysis/coordinator`、`analysis/events`、`probe`、`state`、`commands`）、定跡（`src-tauri/src/book`）、索引（`src-tauri/src/search`）である。ファイルを分割または移動する場合は、先に `src-tauri/tests/source_checks/layering.rs` の `LAYERS` の、どのレイヤーに含めるかを決定する
