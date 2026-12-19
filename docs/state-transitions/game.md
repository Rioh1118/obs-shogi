# 状態遷移表: game（L1）

対象: `src/entities/game/model/provider.tsx` と `reducer.ts`、
`src/entities/kifu/lib/playerCursor.ts`、`src/entities/kifu/model/cursor.ts`、
`src/entities/kifu/lib/advanceWithPlan.ts`、
および分岐メニューを持つ `src/widgets/kifu-stream/`。

上位は [app.md](app.md)。分岐を指す値の分類は [branch-index.md](branch-index.md)、
失敗がどこへ出るかは [failure-surfacing.md](failure-surfacing.md) が持つ。

「**いま居る局面**」と「**これから降りるつもりの変化**」を別々の値で持っている。
2つは `tesuu` と `ForkPointer[]` の組で構造が同じなので、`BranchPlan` と `PlannedCursor` の
brand で型として分けてある（`entities/kifu/model/cursor.ts`）。brand を付けられるのは
`asBranchPlan` と `plannedCursorFrom` だけで、`cursor.forkPointers` を計画として渡すと
tsc が落ちる。同じ取り違えから #226 と #196 が出ている。

イベントを列でなく行に置いてあるのは、この表はイベントが状態より一桁多く、
列に並べると1行が読めない幅になるため。他の表（`app.md` / `engine.md`）とは向きが違う。

## 2つの値

|                             | 意味                                                                       | `te` の範囲                                    | 型                                                                             |
| --------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------ |
| `state.cursor.forkPointers` | **辿った**変化。いま盤に出ている局面をここまで再生するのに使った選択       | `te <= cursor.tesuu` に必ず正規化される        | `KifuCursor`。`cursorFromPlayer` が作る                                        |
| `state.branchPlan`          | **計画した**変化。辿った分に加え、カーソルより先で降りるつもりの選択も持つ | 上限なし。**線の末尾より先の `te` も残りうる** | `BranchPlan`。`mergeBranchPlan` が作り、`PlannedCursor` に載せて widget へ渡す |

**`te <= cursor.tesuu` の範囲では2つは必ず同じ内容になる**（不変条件1）。
食い違うのは `te > cursor.tesuu` の部分だけ。だから取り違えは
「カーソルより**先**の行を操作したとき」にしか表に出ない。手元で一度触った程度では踏まない。

## 状態

`tesuu` は `state.cursor?.tesuu ?? 0` の略。

| 記号   | 状態                       | 判定                                                                                 |
| ------ | -------------------------- | ------------------------------------------------------------------------------------ |
| **G0** | 未ロード                   | `jkf === null`（`cursor === null`、`branchPlan` は `[]`）                            |
| **G1** | カーソルより先の予定が無い | `jkf !== null && !branchPlan.some((fp) => fp.te > tesuu)`。2つの値は同じ内容         |
| **G2** | カーソルより先の計画を持つ | `jkf !== null && branchPlan.some((fp) => fp.te > tesuu)`。先の行にチェックが出ている |

**G1 は「本譜にいる」ではない。** 3手目で変化1を選んでそこに留まれば
`branchPlan = [{te: 3, forkIndex: 0}]` / `tesuu = 3` で `te > tesuu` が無いので G1 だが、
盤は変化の上にいる。G1 が言っているのは「**いま辿っている線**より先の予定が無い」ことだけ。

**G2 はユーザーの1操作では作れない。** 入るには

1. 先の分岐を選ぶ（`applyCursor` → `branchPlan = [{te: 10, forkIndex: 0}]`）
2. 戻る。`cursor.forkPointers` からは `te > 5` が落ちるが、`mergeBranchPlan` が
   `prevPlan.filter((fp) => fp.te > cursor.tesuu)` で計画側には残す

の2手が要る。**2手目を踏まずに実装を確認すると、G2 の列は全部素通りする。**
`te > 線の末尾` の計画が残る場合も G2 に含む。

## 外部の状態（ディスク上の棋譜）

編集系は**メモリを先に更新してから保存し、保存が失敗したら戻す**
（楽観的更新。`docs/rules/common.md` の R-EFF-6）。

| 記号   | 状態                           | 判定                                                                   |
| ------ | ------------------------------ | ---------------------------------------------------------------------- |
| **P0** | 保存先が無い                   | `persistence === undefined`（`activeKifuPath` か `kifuFormat` を欠く） |
| **P1** | メモリとディスクが一致         | 最後の `save` が成功、または失敗して `jkf_restored` が通った           |
| **P2** | **メモリとディスクが食い違う** | `save` が失敗し、かつ `jkf_restored` が**通らなかった**                |

`persistIfPossible` は書かない条件を2つ持つ。`persistence` が無ければ書かない（P0）。
`persistence.absPath !== state.loadedAbsPath` なら書かない
（**開いている棋譜と宛先が食い違う**間に書くと、前の棋譜が新しいファイルへ入る）。
`persistence` を作るのは `GamePersistenceGate` で、`activeKifuPath` と `kifuFormat` の
両方が揃ったときだけ。**そして `GameFileTreeBridge` は3つ揃いでしか `loadGame` しない**ので、
棋譜が載った状態で P0 になる経路は現状の配線には無い。

**P2 は「失敗したら必ず起きる」ではなく、巻き戻しが飛んだときだけ起きる。**
`jkf_restored` は `state.jkf !== expectedJkf` なら何もしない（待っている間に別の
編集や読み込みが入っていたら、巻き戻しがそれを消してしまうため）。
飛んだかどうかは**呼び出し元に返らない** → #301

## イベント

| 記号    | イベント                        | 発生源                                                                                                      |
| ------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| **E1**  | `loadGame`                      | `GameFileTreeBridge`（ツリーで棋譜を開く）                                                                  |
| **E2**  | `resetGame`                     | 棋譜を閉じる                                                                                                |
| **E3**  | `nextMove`                      | → キー / 一覧で ↓ キー / `GameControls`※10                                                                         |
| **E4**  | `previousMove`                  | ← キー / 一覧で ↑ キー / `GameControls`※10                                                                         |
| **E5**  | `goToStart`                     | Home キー / `GameControls`※10                                                                               |
| **E6**  | `goToEnd`                       | End キー / `GameControls`※10                                                                                |
| **E7**  | `goToIndex(n)`                  | 棋譜ストリームの行クリック                                                                                  |
| **E8**  | `applyCursor(c)`                | 検索ヒット / 分岐メニュー / 評価値のグラフ（`TrendView`）                                                  |
| **E9**  | 分岐メニューで「本譜」          | `KifuForkMenu`                                                                                              |
| **E10** | 分岐メニューで「変化 k」        | `KifuForkMenu`                                                                                              |
| **E11** | `makeMove`                      | 盤のクリック                                                                                                |
| **E12** | `setCommentsByCursor`           | コメント欄                                                                                                  |
| **E13** | `swapBranches` / `deleteBranch` | 行メニュー                                                                                                  |
| **E14** | 保存の失敗                      | `persistence.save`（Rust の書き込み）                                                                       |
| **E15** | ワークスペース変更              | `GameFileTreeBridge` / `GamePersistenceGate`                                                                |
| **E16** | 棋譜を載せられない              | `KifuPlayer` 構築の失敗（`loadGame` の `catch`）。`cloneJkf` は `structuredClone` なので実質到達しない       |
| **E17** | 編集の失敗                      | `applyMoveWithBranch` / `assertBranchIndex` の throw（`runWrite` の `catch`） |
| **E18** | 開いている棋譜の改名・移動      | `GameFileTreeBridge` → `renameLoadedPath`（`path_renamed`）※9                                               |
| **E19** | `rewriteHeader`                 | 棋譜の情報のダイアログの「保存」（`KifuHeaderModal`）※11                                                     |
| **E20** | `showRecordedJkf`               | 対局の記録の書き手が書いた中身を盤に出す（保存しない。盤が記録先を開いているときだけ）                      |

`selectSquare` / `selectHand` の失敗は `selectedPosition` の話で、
この表が持つ `cursor` / `branchPlan` / `jkf` を動かさないので扱わない。
`persistIfPossible` の2つ（保存先が無い／保存先が切り替わった）は P0 と
宛先の食い違いの話で、E ではなく P の側で扱う。**残りは** E14 / E16 / E17 と
E3〜E10 のどれかに対応する。

**棋譜の読み取り失敗とパース失敗はこの表に来ない。** `GameFileTreeBridge` は
`activeKifuPath` / `jkfData` / `kifuFormat` が揃ったときだけ `loadGame` を呼ぶので、
パースできなかった棋譜は `loadGame` に届かない。それらは file-tree が `kifu_error` に
落とし、`KifuReadErrorDialog` がモーダルで出す（**数少ない画面に出る失敗**）。
→ [file-tree.md](file-tree.md) の E11 / S5。E16 はその先、パースできた JKF から
`KifuPlayer` を組めなかった場合だけを指す。

## 表

`—` はそのイベントがその状態で起きないか、状態が変わらないもの。
`無視` は早期 return（`if (!state.jkf) return` / `if (!planFromStart) return`）で抜けること。

| イベント                   | G0 未ロード    | G1 先の予定なし                                                                                                                                                                                                        | G2 先の計画あり                                                                                      | テスト |
| -------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------ |
| **E1** `loadGame`          | → G1           | → G1（前の計画は消える）                                                                                                                                                                                               | → G1（同左）                                                                                         | ✓※8    |
| **E2** `resetGame`         | —              | → G0                                                                                                                                                                                                                   | → G0                                                                                                 | ✗      |
| **E3** `nextMove`          | 無視           | いま辿っている線を1手進む                                                                                                                                                                                              | `te = tesuu+1` の計画があればそこへ降りる。壊れた計画は捨てて線をそのまま1手。線の末尾では動かない※1 | △※7    |
| **E4** `previousMove`      | 無視           | 1手戻る。**戻る前の `tesuu` に fork ポインタがあるときだけ G2 へ**                                                                                                                                                     | 1手戻る。G2 のまま                                                                                   | ✗      |
| **E5** `goToStart`         | 無視           | te 0 へ。**`cursor.forkPointers` が空でなければ G2 へ**                                                                                                                                                                | te 0 へ。G2 のまま                                                                                   | ✗      |
| **E6** `goToEnd`           | 無視           | いま辿っている線の葉まで                                                                                                                                                                                               | 計画に沿って降りた葉 → G1。壊れた計画は捨てて線をそのまま進み、葉で止まる※1                          | △※7    |
| **E7** `goToIndex(n)`      | 無視           | `n` までいま辿っている線を進む                                                                                                                                                                                         | `te <= n` の計画に沿って降りる。`n < tesuu` なら G2 のまま                                           | ✗      |
| **E8** `applyCursor(c)`    | 無視           | `c` の局面へ。`c` が `te > c.tesuu` を持てば → G2                                                                                                                                                                      | `c.forkPointers` と旧計画の `te > c.tesuu` を**両方**残す                                            | ✗      |
| **E9** 「本譜」            | 無視           | `te` に選択があれば `applyCursor` で落とす。無ければ `goToIndex(te)`                                                                                                                                                   | 同じ規則。計画に選択があるので `applyCursor` へ行き、本譜へ戻る※2                                    | ✓      |
| **E10** 「変化 k」         | 無視           | 選択済みを再度なら `goToIndex(te)`、別のものなら `applyCursor`                                                                                                                                                         | 同じ規則※2                                                                                           | ✓      |
| **E11** `makeMove`         | 無視           | 手を足して1手進む                                                                                                                                                                                                      | **先の計画が消える** → #226                                                                          | ✗      |
| **E12** コメント保存       | 無視           | 局面は動かない（`forceCommit`）。開いた棋譜と違えば書かない※6                                                                                                                                                          | **先の計画が消える** → #226                                                                          | ✓      |
| **E13** `swap` / `delete`  | 無視           | 棋譜が変わり、カーソルは `res.nextCursor` 由来へ                                                                                                                                                                       | **先の計画が消える。** 消えて正しいのは消した変化を指す分だけ                                          | ✗      |
| **E14** 保存の失敗         | —              | `jkf_restored` が編集前へ戻すので **P1 のまま**。戻せなかったときだけ P2（→ #301）。`error` は棋譜が別物になっていたら積まれない（`write_failed`）。**戻り値では必ず返る**。画面に出るのはコメントの保存と分岐の削除※5 | 同左                                                                                                 | ✗      |
| **E15** ワークスペース変更 | —              | 棋譜が新しいルートの外なら E2 と同じ。取得の成否は見ない※4                                                                                                                                                                 | 同左                                                                                                 | ✓      |
| **E16** 棋譜を載せられない | 棋譜が載らない | 前の棋譜がそのまま残る。`error` に積み、**`Err` を返す**（`error` の読み手は0のまま）。宛先を `loadFailedAbsPath` に、回数を `loadFailedSeq` に残す※3                                                                  | 同左。**計画も残るので、別の棋譜の計画を持ったままになる**                                           | ✓※8    |
| **E17** 編集の失敗         | 無視           | 棋譜も計画も変わらず `error` だけ載る（読み手0）                                                                                                                                                                       | 同左                                                                                                 | ✗      |
| **E18** 改名・移動         | 無視※9         | 棋譜・カーソル・計画は動かない。`loadedAbsPath` だけが新しいパスへ移る※9                                                                                                                                               | 同左。**先の計画も残る**                                                                             | ✓※9    |
| **E19** ヘッダの書き換え   | 無視           | 局面は動かない（`forceCommit`）。棋譜はヘッダだけが変わる。書き込みの間は `isLoading`※11                                                                                                                              | **先の計画が消える** → #226（E12 と同じ `edit` を通る）                                              | ✓      |

### 注

※1 捨てているのは `advanceWithPlan`（`src/entities/kifu/lib/advanceWithPlan.ts`）。
**脱出路は3つあり、結末が2通りに分かれる。**

計画を捨てて `forward` で**いま辿っている線を1手進む**（本譜とは限らない。
変化の中にいれば変化の続きへ進む）:

- `forkIndex` が0以上の整数でない（負・非整数）
- `forkIndex` は0以上の整数だが `forks` の範囲外で、`forkAndForward` が `false` を返す

**1手も動かない**（`forward` を呼ばずに `moved: false` で返る）:

- 線の続きが無い（`!player.currentStream[te]`）。E3 はこのとき盤が動かず、
  E6 はその場が葉なので止まる

**盤の再生そのものは別で、再生できない手に当たれば `forward` が投げる。**
`navigate` の `catch` が `set_error` に落とすが読み手が0なので、そのときは
盤が1手も動かず画面には何も出ない。

※2 振り分けるのは `resolveForkSelection`。比較先は `PlannedCursor` で、
`KifuCursor` は型で弾く。行のチェックとの食い違いは不変条件2 を見る。

※3 **盤には前の棋譜が出たままなのに、保存先だけが新しいファイルになっている。**
`kifu_opened` は `activeKifuPath` を先に更新し、`GamePersistenceGate` はそれを見て
`persistence` を組み直す。`loadGame` が落ちても `state.jkf` は前の棋譜のまま。
この後に1手指すかコメントを1つ保存すると、**検査が止める**
（`persistence.absPath !== state.loadedAbsPath` なので `Err` を返す）。
前の棋譜が新しいファイルへ入ることは無いが、**保存だけが黙って落ちる状態**が残る
（`error` の読み手が0 → #277）。盤には前の棋譜が出たまま。

**載せられなかったこと自体は出る。** `loadGame` の `Err` を `GameFileTreeBridge` が
受けて `notify` する（`failure-surfacing.md` の F-31）。出ないのは**この後の保存が
落ちること**で、それは別の失敗。

**宛先は state にも残る。** `loadFailedAbsPath` に載り、消えるのは **E1（`game_loaded`）と
E2（`reset_state`）だけ**。`loadFailedSeq` はそのたびに1つ進み、**戻らない**——
その棋譜が載るのを待っている側（`usePositionHitNavigation`）が、要求を出した時点の値と
比べて「自分の要求が落ちたか」を見る。回数まで見ないと、前の回の失敗が残っている状態で
同じ棋譜を要求したときに、まだ走っている試行を「もう来ない」と読む。

※4 **開いている棋譜は、いまのワークスペースの中にある。** `FileTreeProvider` が
`rootDir` と `activeKifuPath` を突き合わせ、外に出た時点で `kifu_closed` を撃つ
（`isSameOrDescendantPath`）。ツリーの成否は見ない。取得が失敗しても
「新しいルートの外にある」は変わらないため。新しいルートが前のルートの親なら棋譜は内側に残るので、
そのときは開いたままでよい。

ツリーの取得が成功したときにしか閉じない形だと、取得の失敗で `activeKifuPath` も
`persistence` も旧ワークスペースを指したまま残り、新しいワークスペースを開いている
つもりで旧ワークスペースのファイルに書き込んでいた。

※5 棋譜を書き換える操作は `AsyncResult` を返す。**`state.error` に積んだうえで
呼び出し側にも返す**（積むだけでは届かない。読み手が0）。読んでいるのは2つ。

- `KifuCommentNote`：失敗したら `baseText` を進めずノートの中に出す。
  進めてしまうと `dirty` が落ちて autosave も閉じるときの保存も走らず、
  **画面には「保存済み」だけが出て本文が消える**。
  **楽観的更新の写しを `baseText` に入れないこと。** 走っている保存の最中に対象の手（`face`）を
  組み直すと、まだディスクに無い本文が入って同じ失われ方をする
- `useBranchDeleteConfirm`（`KifuStreamList` が使う）の `confirmDelete`：確認ダイアログの中に出す。
  **失敗したあとは実行ボタンを押せなくする**（押した時点の指定を撃ち直すので、
  失敗の間にメモリ側の棋譜が変わっていると別のものを指す）

盤で1手指したときと分岐の入れ替えの失敗は依然としてどこにも出ない
（`async-result-ignored` の免除の注記）。
→ [failure-surfacing.md](failure-surfacing.md) の F-12a。出口を作るのは #277

**同じファイルへの書き込みは、呼んだ順に1本ずつ送る。** `saveKifuToFile` が
走っている書き込みをファイルごとに覚え、次の書き込みはそれが返ってから Rust へ送る。
ディスクに残るのは最後に呼んだ書き込みの中身になる。Rust の `atomic_write` は
書き先ごとに1つの一時ファイルを使うので、並べて送ると中身が混ざるか、後の1本が失敗する。
並べるのはパスの文字列ごとなので、symlink とそのリンク先のように、別のパスで同じファイルを指す2本は並べない。
Rust は symlink をリンク先へ解いてから書くので、この2本は同じ一時ファイルを使う。
**1本が返らないと、同じファイルへの後の書き込みも送られない。** 返らない書き込みの扱いは #309（#277 に吸収）で未決。

棋譜の情報の保存は、さらに `writesToFileSettled` で先に始まった書き込みが返るのを待ってから E19 を呼ぶ（※11）。

**✓※4 が固定しているのは file-tree の側だけ。** `workspaceGuard.test.tsx` は
`activeKifuPath` が落ちることまでを見る。そこから `resetGame` へ渡る橋渡し
（`GameFileTreeBridge`）と、G2 で計画も消えることは**未検証**。

※6 コメントの保存は、**ノートを開いた時点の棋譜と `state.loadedAbsPath` が同じときだけ**書く。
`setCommentsByCursor` は現在の `state.jkf` を複製して当てるので、棋譜が差し替わったあとに
autosave が撃つと、前のファイルの本文が**次のファイルの同じ手数へ**入る。
`KifuStreamList` が棋譜の変化で開いているノートやメニューを閉じ、`faceKey`（ノートの `face.key`）に
棋譜の識別子を混ぜて Lexical を作り直すが、**エディタを作り直す前に autosave が撃つ競合が残る**ので
この突き合わせが要る。→ #204

**✓※6 が固定しているのはこの突き合わせだけ。** `KifuCommentNote.test.tsx` は
`entities/game` を丸ごとモックしているので、`forceCommit` で局面が動かないことも
G2 で計画が消えること（#226）も**見ていない**。

※7 `△` は「歩き方の部品だけ固定されている」の意。`advanceWithPlan.test.ts` が
1手ぶんの規則（壊れた計画は捨てて線をそのまま進む、線の末尾では動かない）を固定しているだけで、
**`navigate` を通した `state.branchPlan` の遷移（G2 のまま残るか G1 に落ちるか）は
未検証**。`provider.test.tsx` が踏むのは `loadGame` だけ（※8）。

※8 `provider.test.tsx` が固定しているのは `loadGame` の2つ（読み込めた棋譜が
`state` に入ること、盤に載せられない棋譜を弾いて `error` と `Err` を残すこと）。
**E16 を弾く検査は `loadGame` の `buildPlayer(nextJkf, ROOT_CURSOR)` 1行だけ**で、
返り値を使わないので消しても tsc も lint も通る。このテストがその1行を守っている。

E16 を利用者に出すところまでは `gameFileTreeBridge.test.tsx` が持つ。
**橋が `Err` を捨てても tsc は通る**ので、そちらも1本で守っている。

※9 **改名・移動では載せ直さない。** ツリーは `jkfData` を持ち越して
`activeKifuPath` だけを張り替えるので（[file-tree.md](file-tree.md)）、そこで `loadGame` を
撃つと**開いた時点の内容**が盤に戻る——カーソルは `ROOT_CURSOR` へ、計画は空へ、
棋譜は `file-tree.state.jkfData` へ。そのあと1手でも書くと、間の編集を落とした内容が
新しいパスへ保存される。

**見分けているのは橋。** `GameFileTreeBridge` は前回載せた `jkfData` の参照をキャッシュし、
同じなら `renameLoadedPath` で宛先だけを張り替える。`entities/game` はツリーの
`jkfData` を知らず、`entities/file-tree` は盤を知らないので、**この判断ができるのはそこだけ**。
キャッシュするのは**載せられた回だけ**——落ちた回もキャッシュすると、盤に前の棋譜が載ったまま
次の改名で宛先が動き、前の棋譜が改名先のファイルへ入る。

**走っている書き込みと重なる回は別の区分。** 改名は `blockingWrites` を見ないので、
保存が飛んでいる最中に改名すると、その往復が古い名前のファイルを作り直す → #537。
宛先が移ること自体は変わらないが、「改名では宛先だけが移る」で片付く話ではない。

**G0 で `無視` なのは reducer の検査。** `loadedAbsPath` は「盤に載っている棋譜」なので、
載っていないのに値を持つと `FileNode` の `canSkipReopen` が真になり、その行は
押しても開かなくなる。

**`boardSeq` はここでは進まない。** 進めると、「盤の中身が入れ替わったか」を問う側が
改名を入れ替わりと読む。読み手は3つあり、どれも**その棋譜に紐づけて開いていたもの**を
捨てる側にいる。

| 読み手                            | 進めてしまうと                                                                             |
| --------------------------------- | ------------------------------------------------------------------------------------------ |
| `useResetOrientationOnKifuChange` | 名前を直しただけで盤が回る（→ [board-orientation.md](board-orientation.md) の `(B2, E7)`） |
| `KifuStreamList`                  | 開いているノート・分岐メニュー・削除の確認が閉じる                                       |
| `KifuCommentNote`                 | 離脱時の保存が検査に弾かれ、**書きかけの本文が断りも無く消える**                           |

**この3つはパスを見てはいけない。** パスを見る読み手（`FileNode` の `canSkipReopen`、
`useHeaderCenterInfo`、`usePositionHitNavigation`）とは問いが違う——あちらは
「どのファイルか」、こちらは「まだ同じ棋譜か」。区別は `boardSeq` の doc が持つ。

**橋が突き合わせる `jkfData` の参照は、file-tree 側の性質。** 改名で参照が作り直されると
載せ直しが復活し、逆に別のファイルを指しながら参照が残ると盤の棋譜がそちらへ書かれる。
どちらも `entities/file-tree` の `activeKifuReferenceIdentity.test.ts` が固定している——
橋のテストは file-tree をまるごとモックするので、そこでは守れない。

✓ は `gameFileTreeBridgeRename.test.tsx`（橋と保存先の検査を通した形）、
`reducer.test.ts` の `path_renamed`、`kifuStreamFaces.test.tsx`（開いているノートやメニューを閉じる合図）。

※10 キーを受けるのは `features/kifu-navigation-keys`。受ける条件は
[app-layout.md](../spec/screens/app-layout.md) の「キー操作」で、することは `GameControls` のボタンと同じ。
押し続けたときは、1回描くごとに1手まで撃つ。キーのときは、フォーカスも棋譜の一覧へ移る。

※11 **棋譜の情報の保存は、押した時点のメモリの棋譜に、変えた欄だけを当てる。**
ダイアログは同じファイルへ先に始まった書き込みが返るのを待ち（`writesToFileSettled`）、
その後の `rewriteHeader` に変えた欄を渡し、provider が書く時点の棋譜のヘッダに当てる。
開いた時点のヘッダを丸ごと書き戻さないので、待つ間に入ったコメントの保存を消さない。
**待つ間に新しく始まった書き込みは待たない。** コメントの自動保存がその間に走ると、
その後に送る E19 の書き込みが最後に残る（上の「1本ずつ送る」）。
→ `docs/spec/features/kifu-metadata.md` の判断 M18

## ディスクを組で見る

`G × P` の組で見ないと分からないセルがあるので、行を組にする。

| 状態  | E1 `loadGame`（同じファイル）                              | E2 棋譜を閉じる                          | E11 / E12 / E13 / E19 成功 | E14 失敗                                     |
| ----- | ---------------------------------------------------------- | ---------------------------------------- | -------------------- | -------------------------------------------- |
| G1/P1 | ディスクの内容で置き換わる                                 | 捨てて正しい                             | P1 のまま            | 巻き戻しが通れば P1 のまま。飛んだら → G1/P2 |
| G2/P1 | 先の計画が消える → G1/P1                                   | 捨てて正しい                             | P1 のまま            | 同上（飛んだら → G2/P2）                     |
| G1/P2 | **未保存の編集がディスクの内容で上書きされ、黙って消える** | **未保存の編集が保存されずに捨てられる** | → P1 へ復帰          | P2 のまま                                    |
| G2/P2 | **未保存の編集と先の計画の両方が消える**                   | 同上。先の計画も一緒に消える             | → P1 へ復帰          | P2 のまま                                    |

E14 で巻き戻しが飛ぶのは、**待っている間に別の編集や読み込みが入ったとき**だけ
（`expectedJkf` の突き合わせ）。保存を待つ間も盤は次の手やコメントを受けるので、絵空事ではない
（コメントの自動保存は 900ms 後に、開いているノートや確認ダイアログとは無関係に撃つ）。

E2 は `GameFileTreeBridge` が `activeKifuPath` / `jkfData` / `kifuFormat` の
どれかを失った瞬間に `resetGame()` を呼ぶ経路。`reset_state` は保存を挟まない。

E15（ワークスペース変更）の帰結は ※4。

P2 は state の中にフラグが無い。`error` は5箇所で消える（局面を動かすか棋譜を書き換える
操作の先頭4つ — `navigate` / `runWrite` / `loadGame` / `applyCursor` — と、
公開されている `clearError`）ので、
**「保存に失敗したまま操作を続けている」状態を後から判定する手段が無い。**

そもそも `state.error` には**読み手が0**で、上の表の「`error` に載る」は state に載るだけで
画面には出ない。発火元の数と読み手の数を数えているのは
[failure-surfacing.md](failure-surfacing.md) の F-12a（保存）と F-12b（操作）なので、
そちらを見る。この段落が言っているのは保存の側で、F-12a。

分岐メニューの失敗もここに落ちる。壊れた計画が残っていると `applyCursor` の中で
`goto` が `TypeError` を投げ、`catch` が `set_error` に落として終わる。
`closeForkMenu` を先に呼んでいるので選択画面も残らず、**メニューが閉じるだけで
盤もチェックも動かない**。復帰の導線は無い。

## 書き込み — 先の計画を捨てるのは W4〜W6

| #      | イベント         | 実装                                     | `branchPlan` の決め方                                  | G2 で呼ぶと                                                            |
| ------ | ---------------- | ---------------------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------- |
| **W0** | E2               | `reset_state`（`reducer.ts`）            | `initialGameState` の空                                | 棋譜ごと捨てるので自明に正しい                                         |
| **W1** | E1               | `loadGame` → `game_loaded`               | `asBranchPlan([...cursor.forkPointers])`（reducer 側） | 棋譜が変わるので捨てて正しい                                           |
| **W2** | E3〜E7           | `navigate` → `navigated`                 | `mergeBranchPlan(next, plan)`                          | 先の計画が**残る**                                                     |
| **W3** | E8〜E10          | `applyCursor` → `navigated`              | `mergeBranchPlan(next, plan, cursor.forkPointers)`     | 先の計画が**残る**                                                     |
| **W4** | E11 / E12 / E19  | `edit` → `jkf_replaced`                  | `asBranchPlan([...nextCursor.forkPointers])`           | 先の計画が**消える** → #226                                            |
| **W5** | E13（swap）      | `swapBranches` → `jkf_replaced`          | 同上                                                   | 同上                                                                   |
| **W6** | E13（delete）    | `deleteBranch` → `jkf_replaced`          | 同上                                                   | 同上                                                                   |
| **W7** | E14（E11 / E13） | `jkf_restored`（`restoreCursor: true`）  | 編集の**前**の `branchPlan` へ戻す                     | 巻き戻しなので、置く前の組へ戻す                                       |
| **W8** | E14（E12）       | `jkf_restored`（`restoreCursor: false`） | **触らない**（棋譜だけ戻す）                           | 局面を動かさない書き込みで戻すと、待っている間に進めた手数まで巻き戻る |
| **W9** | E18              | `path_renamed`（`reducer.ts`）           | **触らない**（宛先だけ張り替える）                     | 先の計画が**残る**。盤が動いていないので残って正しい                   |
| **W10** | E20             | `recorded_jkf_shown`（`reducer.ts`）     | `mergeBranchPlan(next, plan)`                          | 先の計画が**残る**。本譜の最後の手に居たときだけ新しい最後の手へ進む   |

W4〜W6 は `te > tesuu` の計画を無条件に捨てる。**コメントを1つ保存するだけで、
見ていた変化の予定が消えて手数表示が本譜の長さに戻る**（#226）。
W8 でも戻さないので、**コメントの保存は成功しても失敗しても計画を失う**。
直すなら W4 の側（`jkf_replaced` が `mergeBranchPlan` を使う）で、そこが #226。
W5 / W6 は棋譜が変わって変化が実在しなくなることがあるが、それは「捨てる」ではなく
「作り直す」で扱うべき区別で、今は両方まとめて捨てている。

W3 の第3引数 `overridePlan` に `te > tesuu` を渡す呼び出し側は無い。
`TrendView` は `forkPointers` を空で渡す。`KifuStreamList` は
`descendTo` が `truncateFrom(…, te)` で `te` 以降を落とし、書き足すのは `te` だけなので
`te > tesuu` が構造的に出ない。`usePositionHitNavigation` の `cursorFromLite` は
`normalizeForkPointers(…, tesuu)` を通すので入口で落ちる（根拠は
`src/entities/search/lib/cursorAdapter.ts`）。

## 読み手 — 6箇所。捨てるのは4箇所

| #      | 読み手                                        | 何に使うか                               | 壊れた `forkIndex` を                                 |
| ------ | --------------------------------------------- | ---------------------------------------- | ----------------------------------------------------- |
| **R1** | `leafTesuuOfPlan` → `computeLeafTesuu`             | `view.totalMoves`                        | **捨てる** ✓                                          |
| **R2** | `goToIndex` → `goto`                          | `goto` の第2引数（`te <= index` に絞る） | 捨てない。`goto` は `forkAndForward` の返り値も見ない |
| **R3** | `nextMove` → `advanceWithPlan`                | 次の1手で降りる変化                      | **捨てる** ✓                                          |
| **R4** | `goToEnd` → `advanceToLeafWithPlan`           | 末尾まで降り続ける経路                   | **捨てる** ✓                                          |
| **R5** | `planFromStart` → `buildStreamRows` | 行の並び・チェック・分岐メニューの表示   | **捨てる** ✓                                          |
| **R6** | `planFromStart` → `descendTo`                 | 分岐メニューの選択・コメントの書き込み先 | 捨てない。`applyCursor` → `goto` まで届く             |

捨てる4箇所（R1 / R3 / R4 / R5）は、どれも自分で検査を書かず `advanceWithPlan` を通す。
捨てないのは `goto` に渡す R2 と、`applyCursor` まで値を運ぶ R6 の2つ。
**この表が数えるのは `branchPlan` の読み手であって、走査の実装の数ではない。**
走査は1本（`advanceWithPlan`）で、その根拠は [branch-index.md](branch-index.md) が持つ。

## 検討盤の軸 — T0 と T1

検討盤（[trial-board.md](../spec/features/trial-board.md)）は G0〜G2 と直交する軸で、`state.trial` が持つ。
**T0** は `trial === null`（棋譜盤）、**T1** は検討盤にいる。T1 の間、`GameView` の盤の局面の欄は検討盤の選んでいる行から出し、
棋譜の位置の欄（手数・手の表記・コメント）は棋譜のまま（`GameView` の doc）。テストは `trialBoard.test.tsx` で、名前に升を書く。

| イベント                              | T0                                                                      | T1                                                                                  | テスト   |
| ------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | -------- |
| `enterTrial`                          | 棋譜の局面を元の局面（0行目だけ）にして → T1。盤は変わらない            | 無視（行は変わらない）                                                              | ✓        |
| `passTurn`                            | 無視（手番を渡すのは検討盤の中だけ）                                    | 選んでいる行の局面の手番を渡し、それを0行目にして一覧をやり直す。王手なら無視。置き直しは続く | ✓        |
| `toggleRearrange`                     | 無視                                                                    | 置き直しを入り切りする。掴んでいた駒は離す                                          | ✓        |
| `rearrangeTo`                         | 無視                                                                    | 置き直していなければ無視。局面が違えば、その局面を0行目にして一覧をやり直す（手数の欄は選んでいた行のまま）。掴んでいるものを選択に置く | ✓        |
| 置き直し中の `selectSquare` / `selectHand` | —                                                                 | 無視（盤の押下は `rearrangeTo` へ行く。合法手の升も出さない）                       | ✓        |
| `selectTrialRow` / `exitTrial`        | 無視                                                                    | 行を選ぶ／→ T0。盤は棋譜の位置（動いていない）                                      | ✓        |
| **E1** `loadGame`（成功）             | いまどおり                                                              | → T0。同じ棋譜を開き直すときも                                                      | ✓        |
| **E2** `resetGame`                    | いまどおり                                                              | → T0                                                                                | ✓        |
| **E3〜E6** 手の移動                   | いまどおり                                                              | 検討盤の一覧の中を動く。端より先へは動かない                                        | ✓        |
| **E8** `applyCursor`                  | いまどおり                                                              | → T0 にしてから棋譜をその位置へ（`navigated` が `trial` を消す）                    | ✓        |
| **E7** `goToIndex` / **E9** / **E10** | いまどおり                                                              | 棋譜の一覧が隠れて届かない                                                          | —        |
| **E11** `selectSquare` で手が決まる   | いまどおり（棋譜に積む）                                                | 棋譜に積まず保存もしない。選んでいる行より後を消し、行を足す。`moveGate` は通さない | ✓        |
| **E12** コメント / **E19** ヘッダ     | いまどおり                                                              | T1 のまま                                                                           | ✓（E12） |
| **E14** 保存の失敗で棋譜の位置を戻す  | いまどおり                                                              | → T0。保存を待つ間に入った検討盤の元の局面は、戻した棋譜には無い                    | ✓        |
| **E16** 載せられない                  | いまどおり                                                              | T1 のまま                                                                           | ✓        |
| **E18** 改名・移動                    | いまどおり                                                              | T1 のまま                                                                           | ✓        |
| **E20** `showRecordedJkf`             | いまどおり                                                              | 起きない。対局が始まると `useEndTrialOnGameStart` が T0 にする                      | ✓（`trialHooks.test.tsx`） |

T0 → T1 と T1 の中の変化では、駒の選択（`selectedPosition`）を消す。

## 成りの待ち

成れる手を `selectSquare` で選ぶと、指さずに `state.promotionAsk` を立て、`Board` が移動先の升に選択肢を出す。
`answerPromotion` は、**答えた時点**の `state.trial` で行き先（検討盤の行か棋譜か）を決めて指す。
待ちを捨てるのは `gameReducer` の1か所（`boardChanged`）で、盤に出ている局面を決める欄が替わったときだけ。
テストは `reducer.test.ts` の「成りの待ち」と、押下から見る `boardInput.test.tsx`。

| 待っている間に起きること                                                   | 待ち         | 理由                                                         |
| -------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------ |
| `answerPromotion`                                                          | 降ろして指す |                                                              |
| 手の移動（`navigated`）、手を指して棋譜が替わる、保存の失敗で戻す          | 捨てる       | 手の位置（`cursor.tesuuPointer`）が替わる                    |
| 分岐の入れ替え・削除で、変化の番号だけが替わる（局面は同じ）               | 捨てる       | 手の位置の書き方が替わる。局面の SFEN は reducer が持たない  |
| 対局の記録が届く（`recorded_jkf_shown`）                                   | 盤が動けば捨てる | 動かなければ手の位置も同じなので残る                     |
| 検討盤に入る・戻る・行を移る・手番を渡す・局面の編集を始める               | 捨てる       | `trial` が別の値になる。答えると行き先を取り違える（AC-T13） |
| 棋譜が載る（同じ棋譜を開き直すときも）、棋譜を閉じる                       | 捨てる       | `game_loaded` / `reset_state` が state を組み直す            |
| コメント・ヘッダの書き込み（手の位置は同じ）                               | 残る         | 局面は同じなので、答えればその棋譜に手が積まれる（#999）     |
| 駒の選択を解く・駒台の駒を選ぶ・盤の外を押す                               | 残る         | 待ちは選択と別に持つ。答えると聞いた手が指される             |

## この表が満たすべき不変条件

1. **`te <= cursor.tesuu` の範囲で `branchPlan` と `cursor.forkPointers` は一致する。**
   `mergeBranchPlan` はその範囲を `cursor.forkPointers` からしか取らず（`prevPlan` と
   `overridePlan` は `fp.te > cursor.tesuu` で絞る）、`jkf_replaced` / `game_loaded` は
   `cursor.forkPointers` をそのまま写し、`reset_state` は両方空にする。
   `path_renamed` はどちらにも触らないので、置かれていた組がそのまま残る。
   8つの書き込み経路すべてがこれを守っている。
   **破れると「盤に出ている局面」と「行のチェック」が同じ手数で食い違う。**

2. **画面が「選ばれている」と描いた値と、押したときに比較する値は、食い違っても
   押せる選択肢の中では一致していなければならない。**
   一致判定は `branchPlan` から引く（`resolveForkSelection`）。行のチェックは
   `buildStreamRows` が**実際に降りた**分岐から出るので、計画が `forks` の
   範囲外だったときだけ2つは食い違う。その値はメニューの選択肢に無い（選択肢も同じ
   `forks` から作られる）ので、どの項目を押しても `applyCursor` に落ちる。
   `cursor.forkPointers` と比べても**不変条件1により G1 では一致してしまう**ので、
   取り違えは G2 でしか表に出ない。テストを G1 だけで書くと素通りする。

3. **カーソルより先の計画を捨ててよいのは、棋譜が変わってその変化が実在しなくなったときだけ。**
   コメントの保存も駒を1つ動かすのも「棋譜が変わった」に含めているので、
   関係の無い先の計画まで巻き添えで消える（#226）。

4. **計画は無検証で持ち越される。** `branchPlan` に書き込む側は `forkIndex` を検査しない。
   検査は読む側にあり、`advanceWithPlan` を通る4箇所（R1 / R3 / R4 / R5）が捨てる。
   **`goto` に渡す R2 と `applyCursor` まで運ぶ R6 は捨てない。**
   値の分類は [branch-index.md](branch-index.md)。

## 埋まっていないセル

| セル                                                   | 状態                                                                                                                                                                                               |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GameProvider` 自体の遷移すべて                        | ✓ `persistGuard.test.tsx`（保存先の検査・巻き戻し・コメントが行を止めないこと）。**それ以外は未検証で、上の表で ✗ を付けたものは全部これ**                                                         |
| `GameProvider` の遷移のうち `loadGame` 以外            | **テスト無し。** `provider.test.tsx` が踏むのは `loadGame`（成功と E16）だけ。上の表の ✗ は全部これで、`△` も provider を通る部分は同じく未検証                                                    |
| **E9** / **E10** 分岐メニュー                          | ✓ `cursorSelection.test.ts`。ただし `resolveForkSelection` の**振り分けまで**。`applyCursor` / `goToIndex` を通した結果は未検証                                                                    |
| **E15** でツリーの取得が失敗したとき                   | ✓ `workspaceGuard.test.tsx`（ルートの外に出た棋譜を閉じる）。**読み込み中の区間は未検証** — 取得の途中に編集が走った場合の順序は決めていない                                                             |
| `(G2, P2)` で `loadGame`                               | **テスト無し。** 未保存の編集と先の計画が同時に消える。手で再現していない                                                                                                                          |
| E16 のあとで編集する                                   | ✓ `persistGuard.test.tsx`「宛先が別のファイルを指している間は書かない」。検査が止めることは固定した（※3）                                                                                          |
| `(G1/P2, E2)` 保存に失敗したまま棋譜を閉じる           | **テスト無し。** 巻き戻しが通れば消える編集そのものが無い。飛んだときだけ永久に消える（`resetGame` は保存を挟まない）。**書きかけのコメントは失われる**（→ #314）                                  |
| 線を乗り換えたとき、深い計画をどうするか               | **判断が決まっていない。** `resolveForkSelection` は `te` 以降を落とすが `mergeBranchPlan` が復活させる。乗り換え先に無い変化を指したまま残り、`computeLeafTesuu` が見たことのない葉を返す         |
| R3 / R4 に壊れた `forkIndex` を渡す                    | **テスト無し。** R1 は `leafTesuu.test.ts`、R5 は `streamRows.test.ts` が固定している。捨てない4箇所は誰も固定していない                                                                      |
| R2 / R6 に壊れた `forkIndex` を渡す                    | **テスト無し。** 捨てる側は `advanceWithPlan.test.ts` が共通の実装を固定し、R1 は `leafTesuu.test.ts`、R5 は `streamRows.test.ts` が重ねて固定している。捨てない R2 / R6 は誰も固定していない |
| 行の `branchForkPointers` が計画から作られる           | **テスト無し。** 削除・入れ替えのクエリが「辿っていない変化」を指しうる → #196                                                                                                                       |

## 実装との対応

- 状態と action: `src/entities/game/model/types.ts`、`src/entities/game/model/reducer.ts`
- 書き込み7経路: `src/entities/game/model/provider.tsx`
- 計画の合成: `src/entities/kifu/model/cursor.ts` の `mergeBranchPlan`
- 辿ったカーソルの生成: `src/entities/kifu/lib/playerCursor.ts` の `cursorFromPlayer`
- 計画に沿った走査: `src/entities/kifu/lib/advanceWithPlan.ts`
- 2つの型: `src/entities/kifu/model/cursor.ts` の `KifuCursor` / `PlannedCursor`
- 行と分岐メニュー: `src/widgets/kifu-stream/`
- テスト: `src/entities/game/model/__tests__/provider.test.tsx`（`loadGame` と E16）、
  `src/app/providers/bridges/__tests__/gameFileTreeBridge.test.tsx`（E16 を利用者に出すところ）、
  `src/app/providers/bridges/__tests__/gameFileTreeBridgeRename.test.tsx`（E18）、
  `src/entities/game/model/__tests__/reducer.test.ts`（identity と `path_renamed`）、
  `src/widgets/kifu-stream/lib/__tests__/cursorSelection.test.ts`、
  `src/entities/game/lib/__tests__/streamRows.test.ts`、
  `src/entities/kifu/lib/__tests__/leafTesuu.test.ts`、
  `src/entities/kifu/lib/__tests__/advanceWithPlan.test.ts`、
  `src/entities/kifu/model/__tests__/cursor.test.ts`
