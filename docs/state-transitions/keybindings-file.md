# 状態遷移表: キーの割り当てのファイル（判定）

対象: `src-tauri/crates/settings/src/keybindings.rs`（`load_from`。読んだ段を決める）、
`src/entities/keybinding/lib/resolveKeybindings.ts`（件を当てて印を付ける）、
`src/entities/keybinding/model/keybindingsStore.ts`（読む時と置き方）、
`src/app/providers/bridges/KeybindingsFileBridge.tsx`（上の帯へ届ける）。
書くのは `save_to`（Rust。読み直し・件の比べ・一時ファイル）と `editKeybindingsFile`（TS。計画とやり直し）。
続けて打つキーの状態は「続けて打つキー」の節、記録の欄の状態は「記録のダイアログ」の節。

置き場は `app_config_dir/keybindings.json`。仕様は
[keybindings.md](../spec/features/keybindings.md) の「ファイル」「失敗の見せ方」「状態」。

**読んだ段の出典は Rust**、件の中身は TS が読む（キーの書き方、レジストリ、重なりはどれも TS にある）。
**書くのは設定の「キーの割り当て」タブ（#774）と、知らせの「ファイルから削除」だけ**。書く前に読み直し、Rust が書く直前に件を比べる。
件が計画に使ったものと違えば何も書かずに `conflict` を返し、TS が読み直した件に計画を当て直す（3回まで）。

## 読んだ段と印

**版を件より先に見る。** 先の版が件の形を変えたファイルを、件ごとに「読めない」と数えないため。UTF-8 の BOM は読み飛ばす。
`load_from` は読むだけで、無いファイルを作らず、壊れたファイルを動かさない。

| 記号   | 段・印               | 判定                                                                                              | 割り当て                 | 上の帯（`keybindingsFileNotices`） | テスト |
| ------ | -------------------- | ------------------------------------------------------------------------------------------------- | ------------------------ | ---------------------------------- | ------ |
| **K0** | 無い                 | ファイル（`KEYBINDINGS_FILE`）が無い                                                                                    | 既定                     | 出さない                           | ✓ `a_missing_file_is_reported_and_not_created`、`fileNotices`「無いときと、何も付かないとき」 |
| **K1** | 読めた               | 最上位の値がオブジェクトで、`keybindings` が配列か無い、`version` が1以上の整数（`1.0` も）か無い。空と空白だけも、件の無い v1 | 既定＋読めた件           | 印による                           | ✓ `the_entries_come_back_as_written`、`empty_and_bare_files_are_read_as_version_one_with_no_entries`、`resolveKeybindings`「読めたとき」 |
| **K2** | JSON として読めない  | `serde_json` が読めない。行と、行の中の文字の位置（バイトでなく文字で数える）                      | 既定                     | danger                             | ✓ `invalid_json_reports_the_line_and_column_and_leaves_the_file`、`the_column_counts_characters_not_bytes` |
| **K3** | 形が違う             | 最上位の値がオブジェクトでない／`keybindings` が配列でない／`version` が1以上の整数でない（当たった1つ） | 既定                     | danger                             | ✓ `the_shape_problems_are_told_apart`、`fileNotices`「形が違う」 |
| **K4** | 読めない             | 入出力エラー（権限など）。Rust のコマンドそのものが失敗したときも                                  | 既定                     | danger                             | ✓ `an_unreadable_file_is_not_treated_as_missing`、`keybindingsStore`「コマンドが失敗したら」 |
| M1     | 印: 新しい版         | K1 で `version` が 1 より大きい（64ビットを超える数は上限に丸める）                               | 既定＋1の形で読めた件    | 出さない（warning）                | ✓ `a_newer_version_is_read_with_its_number`、`resolveKeybindings`「新しい版」 |
| M2     | 印: 一部の件が読めない | 件の形が違う、キーの名前を知らない、キーの書き方に合わない、割り当てられない、固定、後の件と重なる | 読めない件を除く         | danger                             | ✓ `resolveKeybindings`「使わない件と知らない操作」「重なり」 |
| M3     | 印: 知らない操作     | `command` がレジストリに無い（`hasOwnProperty` のような元から持つ名前も）。M4 の件は入れない        | その件を除く             | 出さない（info）                   | ✓ `resolveKeybindings`「知らない操作の件は除いて数え」 |
| M4     | 印: 消した操作       | `command`（`-` を外した綴り）が消した操作の一覧（`retiredCommands.ts`）にある                     | その件を除く             | info。「ファイルから削除」付き     | ✓ `retiredCommands.test`「知らない操作と分けて数える」、`fileNotices`「消した操作の件は info で帯に出し」 |

- M1 があるとき M2〜M4 を付けない（1の形で読めない件は、新しい版の書き方かもしれない）。✓ `resolveKeybindings`「1の形で読めた件だけを当て」、`retiredCommands.test`「新しい版のファイルでは数えない」
- 上の帯は2つまで。ファイルの問題の帯は出ても1つ（K2〜K4 のどれか、または M2）、M4 の帯はそれとは別の鍵で出し、別々に引っ込める。帯ごとに、文が前に出したときと同じなら出し直さない（閉じた帯は、その帯の状態が外れてまた付くまで戻らない）。M3 は帯に出さない。✓ `fileNotices`「読めない件と並ぶときは表の順」、`keybindingsFileBridge.test.tsx`「ファイルの問題の帯とは別の帯を」「閉じた帯を出し直さない」
- 「ファイルから削除」は、タブで変えるのと同じ道（書く前に読み直し、件を比べ、外で書き換えられていたら当て直す）で、M4 の件だけを消す。消せたら M4 が外れて帯を引っ込める。書けなければ投げ、帯とタブの知らせの中に失敗を出す。✓ `retiredCommands.test`「ファイルから削除」、`KeybindingsTab.test`「「ファイルから削除」で消え」、`keybindingsFileBridge.test.tsx`「書けなければ投げ」
- `-` の件は、書き方の形だけを見る（割り当てられない・固定・重なりは見ない）。既定にも前の件にも当たらなければ何もしない。✓ `resolveKeybindings`「`-` で当たるものが無ければ」

## 起きたこと × 段

「読み直す」は、Rust の結果を前の結果と JSON の文字列で比べ、**同じなら何もしない**（割り当ても帯もそのまま。閉じた帯は戻らない）。
変わったら割り当てを作り直し、メニューの右のキーを送り直し、帯の状態になったら帯を出し、帯の状態でなくなったら帯を引っ込める。

| 段 \ 起きたこと | 起動 | ウィンドウへ戻る（中身が同じ） | ウィンドウへ戻る（中身が変わった）・外で書き換えられた | 読み手が外れる | タブで変える | 書けない |
| --- | --- | --- | --- | --- | --- | --- |
| まだ読んでいない | 読む。読み終えるまで、キーもメニューの項目も受けない（受けない条件2）。✓ `keybindingsFileKeys.test.tsx`「受けない条件2」、`appMenu`「読み終えるまでは押せず」 | — 起きない（起動で読み始めている。戻ったら同じ読みをもう1つ始めるだけ） | 同左 | 読み終えても置かない。✓ `keybindingsStore`「読み手が外れたら」 | — 起きない（読み終えるまで、タブの検索と押すものは押せない。✓ `KeybindingsTab.test`「読み終える前は」） | — 起きない（書いていない） |
| K0 無い | — 起きない（起動は1回） | 何もしない。✓ `keybindingsStore`「同じ中身を置き直しても」 | 新しい段へ。✓ `keybindingsStore`「起動のときと、ウィンドウにフォーカスが戻ったとき」、`keybindingsFileKeys.test.tsx`「読み直して変わった割り当てで受ける」 | 捨てて、まだ読んでいないへ。✓ 同上 | 読み直して無ければ `{"version":1}` を作って件を書き、K1 へ。✓ `the_first_save_creates_the_file`、`keybindingsStore`「無いファイルは `expected` を null にして作る」 | 割り当てを変えず K0 のまま。記録のダイアログは閉じずに欄の下、行の「初期値に戻す」は上の帯、「すべて初期値に戻す」は確認の中に出す。✓ `keybindingsStore`「書けなければ」、`KeybindingsTab.test`「書けなければ閉じずに」「書けなければ、行は上の帯に」 |
| K1 読めた | — 起きない | 何もしない。帯を出し直さない。✓ `keybindingsFileBridge.test.tsx`「同じ中身を読み直しても」 | 新しい段へ。M2・M4 になったらそれぞれの帯、M1・M3 だけなら帯を引っ込める。✓ `keybindingsFileBridge.test.tsx`「知らない操作の件と新しい版では出さず」、`appMenu`「読み直して割り当てが変わると」 | 同上 | 読み直した件が計画のときと同じなら、変える件だけを消し足して書く（知らない欄・件・順は残す）。違えば読み直した件に当て直す（3回で書けなかったとする）。M1 なら書かずに読み直した段を置く。✓ `a_save_keeps_what_it_does_not_touch_in_order`、`a_save_against_stale_entries_writes_nothing`、`keybindingsStore`「外で書き換えられていたら」「3回でやめて」、`KeybindingsTab.test`「知らない操作の件があっても」「新しい版のファイルでも」 | 元のファイルを残し、割り当てを変えない。出す所は K0 と同じ。✓ `a_failed_write_leaves_the_old_file`、`KeybindingsTab.test`「書けなければ」の2つ |
| K2 JSON として読めない | — 起きない | 何もしない。✓ `keybindingsFileBridge.test.tsx`「同じ中身を読み直しても」 | 新しい段へ。行か文字の位置が変わったら帯を出し直す。✓ 同上 | 同上 | 書かずに、読み直した段を置く。タブの押すものは押せないので、開いていた記録のダイアログからだけ起きる。ダイアログは欄の下に知らせ、主ボタンと「削除」を押せなくする。✓ `a_blocked_file_is_left_as_it_is`、`keybindingsStore`「読み直して編集を止める状態なら」「Rust が書く直前に」、`KeybindingsTab.test`「開いている間に編集を止める状態になったら」 | — 起きない（書かない） |
| K3 形が違う | — 起きない | 何もしない（K2 と同じ比べ方） | 新しい段へ（K2 と同じ） | 同上 | K2 と同じ | — 起きない（書かない） |
| K4 読めない | — 起きない | 何もしない（K2 と同じ比べ方） | 新しい段へ（K2 と同じ） | 同上 | K2 と同じ | — 起きない（書かない） |

- 起動で K2〜K4・M2 に着いたら、自分で消えない帯を「ファイルの場所を開く」付きで出す。✓ `keybindingsFileBridge.test.tsx`「起動のときに読めなければ」「一部の件が読めないときも出す」
- 「ファイルの場所を開く」で開けなければ、info の「設定のフォルダを開けませんでした」。✓ `keybindingsFileBridge.test.tsx`「開けなければ」
- ファイルを見張らない（判断 K19）。外で書き換えられたことは、次にウィンドウへ戻ったときに読んで知る。K3 と K4 の行は K2 と同じ関数（`adoptKeybindingsFile` と橋の `useEffect`）を通り、段で分ける分岐を持たないので、K2 で踏んだテストで代える

## 続けて打つキー

仕様の「状態」の「続けて打つキー」の表。どのキーかを決めるのは `pendingSequence.ts`（時刻に依らない）、
待つ時間とウィンドウから外れたこと、初めから受け直すことは `useKeybindingReceiver.ts`。

| 状態 \ 起きたこと | 始まりのキー | 続きのキー | 着いたキー | 続きに無いキー | 5秒・Esc・ウィンドウから外れる |
| --- | --- | --- | --- | --- | --- |
| 待っていない | 待つ。`preventDefault()` し、キーを出す。✓ `pendingSequence`「始まりのキー」、`keybindingsFileKeys.test.tsx`「1打目で既定の動作を止めて待ち」 | — 起きない（待っていなければ続きは無い） | 操作をする。✓ `pendingSequence`「1打の割り当て」 | 1打として受ける。✓ 同上 | 何もしない。✓ `keybindingsFileKeys.test.tsx`「受けない条件2」ほか、待っていないときのキーを見る全テスト |
| 続きを待つ | — 起きない（待つ間のキーは続き・着いた・続きに無いのどれか） | 待つ。キーを足して出す。✓ `pendingSequence`「続きのキー」 | 操作をして待つのをやめる。部品へ渡さない。✓ `pendingSequence`「着いたキー」、`keybindingsFileKeys.test.tsx`「5秒以内に続ければ着き」「部品より先に受ける」 | 待つのをやめ、初めから受け直す。✓ `keybindingsFileKeys.test.tsx`「続きに無いキーで」「別の割り当ての始まりなら、また待つ」 | 待つのをやめ、キーを消す。Esc はほかに何もしない。✓ `keybindingsFileKeys.test.tsx`「5秒待つと」「Esc は待つのをやめるだけ」「文字の欄の Esc にも届かない」「フォーカスが外れたら」 |

- 修飾キーだけの押下と押し続けの繰り返しは、どの状態でも起きたことに数えない。✓ `keybindingsFileKeys.test.tsx`「修飾キーを押しただけでは」
- 待ち始めるかは、1打のキーと同じ受けない条件と受ける場所で決める。✓ `keybindingsFileKeys.test.tsx`「文字の欄の中と、押すものの上では待ち始めない」「内側の場所が始まりを持てば」
- 待つ間の修飾キーの2回押しは数えない（Shift F のような続きの Shift を2回押しに読まないため）。✓ `keybindingsFileKeys.test.tsx`「待つ間の修飾キーの2回押しは数えない」

## 記録のダイアログ

記録の欄（`keyRecorder.ts`。時刻は渡す）と、主ボタン（`recordingVerdict.ts`）。仕様の「キーを記録するダイアログ」。
修飾キーを1回押して離すと、300ms の間だけ2回目を待つ（下の表の「2回目を待つ」）。

| 欄 \ 起きたこと | 修飾キーでないキー | 修飾キーを押して離す | 2回目を待つ間に同じ修飾キー | 300ms 経つ | Enter（修飾キー無し） | Esc |
| --- | --- | --- | --- | --- | --- | --- |
| 空 | 1打目。✓ `keyRecorder`「修飾キーを押したまま別のキーを押すと1打」 | 2回目を待つ。✓ `keyRecorder`「300ms 以内に同じ修飾キーを2回」 | 2回押し。⌘・Win・Super なら断った。✓ 同上、「⌘ の2回押しは断る」 | 待っていれば「1回だけ」。✓ `keyRecorder`「1回だけ押して離し」 | 主ボタンが押せないので何もしない。✓ `KeybindingsTab.test`「空・修飾キーを1回押した後・断ったの欄では」 | ダイアログを閉じ、何も変えない。✓ `KeybindingsTab.test`「空・修飾キーを1回押した後・断ったの欄では」（断った後の空） |
| 1回だけ・断った | 1打目から。✓ `keyRecorder`「その後の F は F になる」「どちらも欄は空と同じ」 | 空と同じ。✓ `keyRecorder`「どちらも欄は空と同じ」 | 空と同じ。✓ 同上 | 空と同じ | 空と同じ（主ボタンが押せない）。✓ `KeybindingsTab.test`「空・修飾キーを1回押した後・断ったの欄では」（断った。1回だけは、2回目を待つ間の Enter で代えている。どちらも欄は打鍵の無い形で、主ボタンを押せない） | 空と同じ |
| 打鍵がある（2回押しも） | 3打までは足す。4打目と2回押しの後はそのキーから。✓ `keyRecorder`「3打まで並べる」「4打目を押すと」「2回押しの後のキーは並べ直す」 | 記録しない。✓ `keyRecorder`「欄に打鍵があるときは」 | — 起きない（打鍵があると待たない） | — 起きない | 主ボタンが押せれば決める。押せなければ何もしない。✓ `KeybindingsTab.test`「⌘G を押し Enter で足す」「Enter でも書かない」 | 空と同じ。✓ `KeybindingsTab.test`「Esc で記録のダイアログだけが閉じ」 |

- 押し続けの繰り返しと、ほかの修飾キーを押したままの修飾キーは数えない。✓ `keyRecorder`「押し続けの繰り返し」「ほかの修飾キーも押していれば」
- 欄にフォーカスがある間は `useKeybindingReceiver` が何も受けない（2回押しも）。続きを待っていたらやめる。✓ `keybindingsFileKeys.test.tsx`「記録の欄にフォーカスがある間」
- 決めた後は上の「タブで変える」「書けない」の列。書けたら閉じ、書けなければ閉じない
- 閉じた後や、行の「初期値に戻す」「キーで検索」を終えた後に押していたものが消えたら、フォーカスをその行か文字の欄へ戻す（設定のモーダルの外へ落とさない）。
  ✓ `KeybindingsTab.test`「フォーカス」の7つ

## この表が満たすべき不変条件

1. **アプリが書くのは、タブで変えたときだけ。** 読めないファイル（K2〜K4）と新しい版（M1）は書かず、動かさない。利用者が直すまで残す
6. **書くときは、外で足された件と、知らない欄・件・順を残す。** 書けなければ割り当ては変わらない
2. **読めなかったファイルでも既定のキーで動く。** どの段でも割り当ては空にならない
3. **1つの件の誤りで、ほかの件を捨てない**（M2 と M3 は、その件だけを除く）
4. **同じ中身を読み直しても、見た目も割り当ても変えない**（閉じた帯を戻さない）
5. **読み終えるまで、キーもメニューの項目も受けない**（既定で受けてから、ファイルのキーに変わる間を作らない）

## 埋まっていないセル

- K3・K4 の「中身が変わった」「タブで変える」: K2 と同じ経路で、段で分ける分岐が無いので、K2 のテストで代えている
- 記録のダイアログの「1回だけ・断った」の 300ms と Esc: 欄の中身で分ける分岐が無い
  （300ms は2回目を待っていなければ何もせず、Esc はモーダルが閉じる）ので、空と断った後のテストで代えている

テストは `keybindings.rs` の `tests`（Rust）、`entities/keybinding/lib/__tests__/`（`resolveKeybindings`・`fileNotices`・`pendingSequence`）、
`entities/keybinding/model/__tests__/`（`keybindingsStore`・`keybindingsFileKeys.test.tsx`・`appMenu`）、
`app/providers/bridges/__tests__/keybindingsFileBridge.test.tsx`（上の帯）、
`lib/__tests__/keyRecorder.test.ts`（記録の欄）、`features/settings/ui/keybindings-tab/__tests__/KeybindingsTab.test.tsx`（タブと記録のダイアログ）。
