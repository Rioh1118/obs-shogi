# 状態遷移表: キーの割り当てのファイル（判定）

対象: `src-tauri/crates/settings/src/keybindings.rs`（`load_from`。読んだ段を決める）、
`src/entities/keybinding/lib/resolveKeybindings.ts`（件を当てて印を付ける）、
`src/entities/keybinding/model/keybindingsStore.ts`（読む時と置き方）、
`src/app/providers/bridges/KeybindingsFileBridge.tsx`（上の帯へ届ける）。
続けて打つキーの状態は、下の「続けて打つキー」の節。

置き場は `app_config_dir/keybindings.json`。仕様は
[keybindings.md](../spec/features/keybindings.md) の「ファイル」「失敗の見せ方」「状態」。

**読んだ段の出典は Rust**、件の中身は TS が読む（キーの書き方、レジストリ、重なりはどれも TS にある）。
**この刻み（第3）はファイルを書かない。** 書くのは設定の「キーの割り当て」タブ（第4の刻み、#774）で、
下の表の「タブで変える」「書けない」の列はそこで埋める。

## 読んだ段と印

**版を件より先に見る。** 先の版が件の形を変えたファイルを、件ごとに「読めない」と数えないため。UTF-8 の BOM は読み飛ばす。
`load_from` は読むだけで、無いファイルを作らず、壊れたファイルを動かさない。

| 記号   | 段・印               | 判定                                                                                              | 割り当て                 | 上の帯（`keybindingsFileNotices`） | テスト |
| ------ | -------------------- | ------------------------------------------------------------------------------------------------- | ------------------------ | ---------------------------------- | ------ |
| **K0** | 無い                 | ファイル（`KEYBINDINGS_FILE`）が無い                                                                                    | 既定                     | 出さない                           | ✓ `a_missing_file_is_reported_and_not_created`、`fileNotices`「無いときと、何も付かないとき」 |
| **K1** | 読めた               | 根がオブジェクトで、`keybindings` が配列か無い、`version` が1以上の整数（`1.0` も）か無い。空と空白だけも、件の無い v1 | 既定＋読めた件           | 印による                           | ✓ `the_entries_come_back_as_written`、`empty_and_bare_files_are_read_as_version_one_with_no_entries`、`resolveKeybindings`「読めたとき」 |
| **K2** | JSON として読めない  | `serde_json` が読めない。行と、行の中の文字の位置（バイトでなく文字で数える）                      | 既定                     | danger                             | ✓ `invalid_json_reports_the_line_and_column_and_leaves_the_file`、`the_column_counts_characters_not_bytes` |
| **K3** | 形が違う             | 根がオブジェクトでない／`keybindings` が配列でない／`version` が1以上の整数でない（当たった1つ） | 既定                     | danger                             | ✓ `the_shape_problems_are_told_apart`、`fileNotices`「形が違う」 |
| **K4** | 読めない             | 入出力エラー（権限など）。Rust のコマンドそのものが失敗したときも                                  | 既定                     | danger                             | ✓ `an_unreadable_file_is_not_treated_as_missing`、`keybindingsStore`「コマンドが失敗したら」 |
| M1     | 印: 新しい版         | K1 で `version` が 1 より大きい（64ビットを超える数は上限に丸める）                               | 既定＋1の形で読めた件    | 出さない（warning）                | ✓ `a_newer_version_is_read_with_its_number`、`resolveKeybindings`「新しい版」 |
| M2     | 印: 一部の件が読めない | 件の形が違う、キーの名前を知らない、キーの書き方に合わない、割り当てられない、固定、後の件と重なる | 読めない件を除く         | danger                             | ✓ `resolveKeybindings`「使わない件と知らない操作」「重なり」 |
| M3     | 印: 知らない操作     | `command` がレジストリに無い（`hasOwnProperty` のような元から持つ名前も）                          | その件を除く             | 出さない（info）                   | ✓ `resolveKeybindings`「知らない操作の件は除いて数え」 |

- M1 があるとき M2 と M3 を付けない（1の形で読めない件は、新しい版の書き方かもしれない）。✓ `resolveKeybindings`「1の形で読めた件だけを当て」
- 上の帯に出す知らせは出ても1つ（K2〜K4 のどれか、または M2）。M3 は M2 と並ぶが帯に出さない。✓ `fileNotices`「読めない件と並ぶときは表の順」
- `-` の件は、書き方の形だけを見る（割り当てられない・固定・重なりは見ない）。既定にも前の件にも当たらなければ何もしない。✓ `resolveKeybindings`「`-` で当たるものが無ければ」

## 起きたこと × 段

「読み直す」は、Rust の結果を前の結果と JSON の文字列で比べ、**同じなら何もしない**（割り当ても帯もそのまま。閉じた帯は戻らない）。
変わったら割り当てを作り直し、メニューの右のキーを送り直し、帯の状態になったら帯を出し、帯の状態でなくなったら帯を引っ込める。

| 段 \ 起きたこと | 起動 | ウィンドウへ戻る（中身が同じ） | ウィンドウへ戻る（中身が変わった）・外で書き換えられた | 読み手が外れる | タブで変える | 書けない |
| --- | --- | --- | --- | --- | --- | --- |
| まだ読んでいない | 読む。読み終えるまで、キーもメニューの項目も受けない（受けない条件2）。✓ `keybindingsFileKeys.test.tsx`「受けない条件2」、`appMenu`「読み終えるまでは押せず」 | — 起きない（起動で読み始めている。戻ったら同じ読みをもう1つ始めるだけ） | 同左 | 読み終えても置かない。✓ `keybindingsStore`「読み手が外れたら」 | — 第4の刻み | — 第4の刻み |
| K0 無い | — 起きない（起動は1回） | 何もしない。✓ `keybindingsStore`「同じ中身を置き直しても」 | 新しい段へ。✓ `keybindingsStore`「起動のときと、ウィンドウにフォーカスが戻ったとき」、`keybindingsFileKeys.test.tsx`「読み直して変わった割り当てで受ける」 | 捨てて、まだ読んでいないへ。✓ 同上 | — 第4の刻み（初めて変えたときに作る） | — 第4の刻み |
| K1 読めた | — 起きない | 何もしない。帯を出し直さない。✓ `keybindingsFileBridge.test.tsx`「同じ中身を読み直しても」 | 新しい段へ。M2 になったら帯、M1・M3 だけなら帯を引っ込める。✓ `keybindingsFileBridge.test.tsx`「知らない操作の件と新しい版では出さず」、`appMenu`「読み直して割り当てが変わると」 | 同上 | — 第4の刻み（M1 があれば書かない） | — 第4の刻み |
| K2 JSON として読めない | — 起きない | 何もしない。✓ `keybindingsFileBridge.test.tsx`「同じ中身を読み直しても」 | 新しい段へ。行か文字の位置が変わったら帯を出し直す。✓ 同上 | 同上 | — 第4の刻み（書かない） | — 第4の刻み |
| K3 形が違う | — 起きない | 何もしない（K2 と同じ比べ方） | 新しい段へ（K2 と同じ） | 同上 | — 第4の刻み（書かない） | — 第4の刻み |
| K4 読めない | — 起きない | 何もしない（K2 と同じ比べ方） | 新しい段へ（K2 と同じ） | 同上 | — 第4の刻み（書かない） | — 第4の刻み |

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

## この表が満たすべき不変条件

1. **アプリはこのファイルを作らず、動かさず、書き換えない**（第3の刻みの間）。読めないファイルは既定で動き、利用者が直すまで残す
2. **読めなかったファイルでも既定のキーで動く。** どの段でも割り当ては空にならない
3. **1つの件の誤りで、ほかの件を捨てない**（M2 と M3 は、その件だけを除く）
4. **同じ中身を読み直しても、見た目も割り当ても変えない**（閉じた帯を戻さない）
5. **読み終えるまで、キーもメニューの項目も受けない**（既定で受けてから、ファイルのキーに変わる間を作らない）

## 埋まっていないセル

- 「タブで変える」「書けない」の列: 書く処理はこの刻みに無い（第4の刻み、#774）
- K3・K4 の「中身が変わった」: K2 と同じ経路で、段で分ける分岐が無いので、K2 のテストで代えている

テストは `keybindings.rs` の `tests`（Rust）、`entities/keybinding/lib/__tests__/`（`resolveKeybindings`・`fileNotices`・`pendingSequence`）、
`entities/keybinding/model/__tests__/`（`keybindingsStore`・`keybindingsFileKeys.test.tsx`・`appMenu`）、
`app/providers/bridges/__tests__/keybindingsFileBridge.test.tsx`（上の帯）。
