# 決定表: プリセットのファイルの読み込みと保存

対象は `src-tauri/crates/settings/src/presets.rs` の `load_from` と `save_to` である。Rust は状態を保持しない。ファイル（アプリの設定のフォルダの `engine_presets.json`）の内容から、毎回判定する。画面では、`src/entities/engine-presets/model/provider.tsx` の `EnginePresetsProvider` が、読み込みの結果（`revisionRef`、`writableRef`、`presetsRef`）を保持する。通知は `src/app/providers/bridges/PresetsFileBridge.tsx` が表示する。通知の文は `src/app/providers/bridges/presetsFileNotice.ts` にある。

確認する動作: プリセットのファイルが、どの内容の場合も、読み取れなかった内容を上書きしないか。他のプログラムが書き込んだ内容を、通知しないで上書きしないか。

## 要約

- 規則は20個である。「テストなし」の規則は3個である（F3x、F1w、S5）。影響が最も大きい規則は F1w である。移行の途中で他のプログラムが書き込んだファイルを上書きする不具合を、テストが検出しない
- 一部の分岐にテストがない規則は1個である（F1b の、`.bak` の書き込みが失敗する分岐）
- 次に実施する作業は、作成するテストが4件である

## 条件

| ID  | 条件                                 | 判定する箇所              |
| --- | ------------------------------------ | ------------------------- |
| C1  | ファイルを読み取れるか               | `load_from` の `fs::read` |
| C2  | JSON と、最上位の形式                | `parse`                   |
| C3  | `version` の値                       | `version_field`           |
| C4  | 各プリセットを読み取れるか           | `split_entries`           |
| C5  | 元のファイルを `.bak` に保存できるか | `back_up_original`        |
| C6  | 渡した `revision` と、ディスクの内容 | `save_to`                 |

- ファイルの形式は2つである。バージョン1は `{ "presets": [...] }` で、`version` がない。バージョン2は `{ "version": 2, "presets": [...] }` である。プリセットのプロパティの形式は同じである
- C2 と C3 は、`version`、最上位の形式、各プリセットの順序で判定する。先頭の UTF-8 の BOM は無視する
- C4 で必須のプロパティは `id` だけである。`id` が空白だけのプリセットは、読み取れないプリセットである。ないプロパティは既定値で読み取る
- C6 の `revision` は、ファイルの内容のハッシュ（FNV-1a の64ビット）とバイト数から作成した文字列である（`revision_of`）。読み込みと保存の結果で、画面に返す

## 規則

### 読み込み

`load_from` は、次の順序で判定する。テストは、指定がない場合は `src-tauri/crates/settings/src/presets.rs` にある。「書き込める」と「書き込めない」は、結果の `writable` の値である。

- F0: ファイルがない場合は、0件で、書き込める。通知はない
  - テスト: `a_first_save_creates_the_file_and_the_revision_chains`
- F5: ファイルを読み取れない場合（入出力のエラー）は、0件で、書き込めない。通知は `unreadable` である
  - テスト: `an_unreadable_file_is_neither_treated_as_missing_nor_written`
- F3: 読み取れない形式の場合は、ファイルを `engine_presets.unreadable-<時刻>.json` に移動する。0件で、書き込める。通知は `recovered` である。読み取れない形式は、次のどれかである。JSON として読み取れない。最上位がオブジェクトではない。`version` が、数ではない、負の数、または小数である。`presets` が配列ではない。同じ名前のファイルがある場合は、時刻の後に番号を追加する
  - テスト: `a_broken_file_is_moved_aside_before_starting_empty`、`a_top_level_of_the_wrong_shape_counts_as_broken`、`a_negative_version_counts_as_broken`、`a_fractional_version_counts_as_broken`、`a_broken_file_moves_to_a_name_that_avoids_earlier_ones`
- F3x: F3 で、ファイルを移動できなかった場合は、0件で、書き込めない。通知は `notRecovered` である。テストなし
- F4: `version` が2より大きい場合（64ビットを超える数を含む）は、読み取れたプリセットを返す。書き込めない。通知は `newerVersion` である。`presets` が配列ではない場合は、0件にする。読み取れないプリセットの件数は、0にする
  - テスト: `a_newer_version_is_read_but_never_written`、`a_newer_version_is_decided_before_the_shape`
- F2: `version` が2の場合（`2.0` を含む）は、読み取れたプリセットを返す。書き込める。通知はない
  - テスト: `hand_edited_forms_are_read_rather_than_moved_aside`、`a_file_without_presets_reads_as_empty`
- F1: `version` がない場合、`null` の場合、2未満の場合は、元のファイルを 「engine_presets.v<元のバージョン>.bak」 に保存する。次に、ファイルを読み取り直して、内容が変わっていないことを確認して、バージョン2で書き込む。書き込める。通知は `migrated` である。`.bak` に同じ内容のファイルがある場合は、書き込まない。内容が異なるファイルがある場合は、「engine_presets.v<元のバージョン>.bak-<時刻>」 に保存する
  - テスト: `a_v1_file_is_kept_as_is_and_rewritten_as_v2`、`the_same_original_reuses_the_existing_backup`、`a_different_v1_does_not_overwrite_the_earlier_backup`
- F1b: F1 で、`.bak` に保存できなかった場合は、移行しないで、読み取れたプリセットを返す。書き込めない。通知は `backupFailed` である
  - テスト: `an_original_that_cannot_be_kept_is_not_migrated`。このテストは、`.bak` の名前にフォルダを配置して、`.bak` の読み取りを失敗させる。`.bak` の書き込みが失敗する分岐を検査するテストはない
- F1w: F1 で、読み取り直したファイルの内容が変わっていた場合と、バージョン2で書き込めなかった場合は、読み取れたプリセットを返す。書き込めない。通知は `migrationFailed` である。テストなし
- F6: F1 と F2 で、読み取れないプリセットがある場合は、そのプリセットだけを除いて返す。件数を `unreadableCount` で返す。保存では、読み取れないプリセットの元の値を、配列の末尾に書き込む。画面は、件数を、種類が `warning` の通知で表示する（`PresetsFileBridge.tsx`）。F4 では件数が0なので、この通知を表示しない
  - テスト: `one_broken_entry_does_not_take_the_others_down`、`a_blank_id_counts_as_empty`。画面の通知は、`src/app/providers/bridges/__tests__/presetsFileBridge.test.tsx` の「読めなかった件があれば件数を伝える」

### 保存

`save_to` は、書き込む直前にディスクのファイルを読み取り直して、次の順序で拒否する。どれにも該当しない場合は、バージョン2で書き込んで、新しい `revision` を返す。

- S1: `id` が空白だけのプリセットがある場合は、`invalid` で拒否する
  - テスト: `an_empty_id_is_refused`
- S2: ディスクのファイルを読み取れない場合は、`readOnly` で拒否する
  - テスト: `an_unreadable_file_is_neither_treated_as_missing_nor_written`
- S3: ディスクの内容の `revision` が、渡した `revision` と異なる場合は、`conflict` で拒否する。読み込みの後に、他のプログラムが書き込んだ場合と、ファイルを削除した場合が該当する。新しいバージョンのファイル、または読み取れない形式のファイルに変わった場合を含む
  - テスト: `a_save_after_someone_else_wrote_is_refused`、`a_save_after_the_file_was_removed_is_refused`
- S4: `revision` は同じで、ディスクのファイルがバージョン2ではない場合は、`readOnly` で拒否する。F1b、F3x、F4 で読み込んだ後の保存と、F1w のうち書き込みに失敗した場合の保存が該当する。F1w のうち、移行の途中で他のプログラムが書き込んだ場合は、`revision` が異なるので、S3 に該当する
  - テスト: `an_unmigrated_file_is_never_overwritten`、`a_newer_version_is_read_but_never_written`、`a_broken_file_is_never_overwritten`
- S5: 書き込みに失敗した場合は、`io` で拒否する。テストなし

### 画面の処理

テストは、指定がない場合は `src/entities/engine-presets/model/__tests__/provider.test.tsx` にある。

- V1: 変更（作成、複製、更新、削除）は、Rust の保存が成功した後に、画面の一覧に反映する。拒否された場合は、一覧を変更しないで、拒否の種類を state に保持する
  - テスト: 「保存が断られたら、画面は変えずに理由を残す」「作成・削除も書けなければ画面に出さない」「読んだ版を保存に渡し、書けたら版を差し替える」
- V2: 変更は、1件ずつ順番に保存する（`createSerialQueue`）。次の変更は、最後に保存できた一覧から作成する
  - テスト: 「描画を挟まずに続けた変更は、どちらも残る」「同時に呼んだ変更は1本ずつ通り、どちらも書ける」
- V3: 書き込めない状態で読み込んだ場合は、設定の「エンジン管理」のタブが、変更の操作を無効にする（`src/features/settings/ui/engine-tab/PresetSection.tsx`）。操作された場合も、保存を呼び出さないで、`readOnly` を返す
  - テスト: 「書けない状態で開いたら、0件でも既定の1件を書かず、変更も断る」、`src/features/settings/ui/tabs/__tests__/engineTabActions.test.tsx` の「書けないファイルでは変更の操作を押せない」
- V4: 初回の読み込みの結果が0件で、書き込める場合は、既定の1件を保存してから、一覧に表示する。「もう一度読み込む」（`reload`）の結果が0件の場合は、保存しないで、0件のままにする。保存できなかった場合は、0件のままにして、拒否の種類を保持する
  - テスト: 「書ける状態で0件なら、既定の1件を書いてから出す」「0件で開いて既定の1件を書けなかったら、その理由が残る」「書いた版で次の保存を行う」
- V5: 読み込みの呼び出しが失敗した場合は、「もう一度読み込む」のボタンがある通知のバーを表示する
  - テスト: `src/app/providers/bridges/__tests__/presetsFileBridge.test.tsx` の「読み込めなかったら読み直すボタンを持つ帯を出す」

通知の種類と、ボタンの割り当ては、`presetsFileNotice.ts` の `LOAD_NOTICE_BUILDERS` と `PRESETS_SAVE_NOTICES` にある。`migrated` だけが、種類が `info` の、自動で消える通知である。他の通知は、通知のバーである。保存の拒否の種類には、Rust が返す4個の他に、画面が形式を判定できなかった場合の `unknown` がある。

保存の拒否は、通知のバーで表示する。ボタンは、`conflict` と `readOnly` が「もう一度読み込む」、`io`、`invalid`、`unknown` が「設定を開く」である。`conflict` の本文には、編集中の入力が、読み込むと元に戻ることを記載する。どの本文も、変更を保存していないことを記載する（`presetsFileBridge.test.tsx` の「保存の失敗の本文は、どれも変更を保存していないと言う」）。

- 読み込みが成功するたびに `loadSeq` を加算する。読み込みの結果が前回と同じ場合も、通知を再び表示するためである

## 不変条件

1. 読み取れなかったファイルを上書きしない。上書きする前に、別の名前に移動する（F3）。移動できない場合と、形式を判定できない場合は、書き込まない（F1b、F1w、F3x、F4、F5、S2、S4）
2. アプリが定義していないプロパティと、読み取れないプリセットを削除しない。最上位のプロパティ、1件のプリセットのプロパティ、`analysis` のプロパティ、読み取れないプリセットの元の値は、保存の後も残る（`fields_it_does_not_know_survive_a_save`、`fields_it_does_not_know_inside_analysis_survive_a_save`）。数値の表記と、プロパティの順序は保持しない
3. バージョン2より前のファイルの、移行する前の内容を、1つは残す。`.bak` に保存できない場合は、移行しない。移行していないファイルには、`save_to` も書き込まない
4. 他のプログラムの変更を、通知しないで上書きしない。保存と移行は、書き込む直前にファイルを読み取り直す。読み取り直してから書き込むまでの間に、他のプログラムが書き込んだ内容は、検出できない。ファイルのロックを取得しないためである
5. 画面が表示している一覧は、ディスクに保存できた一覧である（V1）

## 設計の判断

- 書き込めるかどうかは、Rust が判定する。画面の `writable` は、変更の操作を無効にするための値で、保存を拒否するのは `save_to` である
- `version` を、最上位の形式より先に判定する。新しいバージョンが `presets` の形式を変更したファイルを、読み取れない形式と判定すると、ファイルを別の名前に移動して、0件から開始する。次の保存で、新しいバージョンのデータがなくなる
- 読み取れないファイル（F5）を、ファイルがない場合（F0）と同じ結果にしない。同じ結果にすると、次の保存で上書きする
- 画面の一覧を、保存の前に変更しない。先に変更すると、保存できなかった変更が画面にだけ残り、次にアプリを起動した時点でなくなる。プリセットを編集するダイアログの動作は、`docs/spec/screens/engine-preset-dialog.md` の「エラーの表示」に記載している
- 変更を1件ずつ保存する理由は2つである。連続した2つの変更の一方がなくなることを防止する。自分の直前の保存が原因で、`conflict` になることを防止する
- ファイルの形式のバージョンを増やす場合に変更する箇所は3つである。`CURRENT_VERSION`。`upgrade` に追加する1つの段階。その段階のテスト
- バージョン1の形式だけを読み取る、旧いバージョンのアプリで、バージョン2のファイルを開いた場合の動作は、次の3つである。旧いバージョンのアプリのコードは現在のリポジトリにないので、この文書の作成では確認していない
  - バージョン2のファイルは読み取れる。読み取れないプリセットを含むファイルは読み取れない
  - 保存すると、`version`、アプリが定義していないプロパティ、読み取れないプリセットがなくなり、バージョン1の形式に戻る
  - そのファイルを現在のバージョンのアプリで開くと、バージョン1として移行する。`.bak` のファイルが1つ増える
- 保存済みのファイルとの互換の条件は、`docs/spec/features/engine-standardization.md` の「保存済みのプリセットとの互換」に記載している
- 初回の読み込みは、設定の読み込みと同時に開始する。順番に読み込むと、起動の時間が、2つの読み込みの合計になるためである

## 次に実施する作業

### テストを作成する

テストを作成するファイルは、全部 `src-tauri/crates/settings/src/presets.rs` である。

- F3x: 「f3x_a_broken_file_that_cannot_be_moved_is_opened_read_only」
- F1w: 「f1w_a_file_changed_during_the_migration_is_not_overwritten」
- F1b（`.bak` の書き込みが失敗する分岐）: 「f1b_a_backup_that_cannot_be_written_stops_the_migration」
- S5: 「s5_a_failed_write_is_refused_as_io」

F3x、F1b、S5 のテストは、ファイルの移動と書き込みを失敗させる方法が必要である。現在のテストには、この方法がない。
