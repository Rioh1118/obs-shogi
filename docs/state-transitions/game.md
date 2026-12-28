# 状態遷移表: 盤と棋譜のカーソル

対象は `src/entities/game/model/provider.tsx` の `GameProvider` と、`src/entities/game/model/reducer.ts` の `gameReducer` である。状態を保持する型は `GameContextState`（`src/entities/game/model/types.ts`）である。カーソルを作成する処理は `src/entities/kifu/lib/playerCursor.ts` と `src/entities/kifu/model/cursor.ts` にある。分岐の計画に従って進む処理は `src/entities/kifu/lib/advanceWithPlan.ts` にある。棋譜の指し手の一覧は `src/widgets/kifu-stream/` にある。

この文書は3つの状態遷移表を記載する。棋譜の表は、盤に棋譜があるかどうかと、分岐の計画（`state.branchPlan`）を扱う。ディスクの表は、メモリの棋譜と、棋譜のファイルの内容が一致するかどうかを扱う。検討盤の表は棋譜盤と検討盤の切り替えを扱う。3つの表の後に、成りの選択を待っている間の動作、分岐の計画を書き込む経路、分岐の計画を読み取る場所を記載する。

次の内容はこの文書に記載しない。

- `KifuCursor` を作成する規則、`tesuuPointer` の規則、`reachedCursor` の規則は、`CLAUDE.md` の「誤りやすいコード」に記載している
- 棋譜のファイルの読み取りの失敗と、構文解析の失敗は、`docs/state-transitions/file-tree.md` に記載している
- 分岐の候補の位置の値（`BranchIndex`）の規則は、`docs/state-transitions/branch-index.md` に記載している
- 失敗ごとの通知の種類は `docs/state-transitions/failure-surfacing.md` に記載している
- Rust の対局の状態は `docs/state-transitions/game-session.md` に記載している。`docs/state-transitions/game-session.md` の G0、G1、G2 は、この文書の G0、G1、G2 とは別の状態である
- 駒の選択（`state.selectedPosition`）の動作は、`docs/spec/screens/board.md` の「操作と結果」に記載している

確認する動作: 手の移動、棋譜の編集、保存の失敗、棋譜の切り替えがどの順序で発生しても、盤の局面、指し手の一覧の選択の表示、棋譜のファイルの内容が、同じ棋譜の同じ位置を表すか。

## 要約

- 組み合わせは3つの表の合計で145個である。棋譜の表が60個、ディスクの表が33個、検討盤の表が52個である
- 「テストなし」の組み合わせは19個である。棋譜の表が9個、ディスクの表が7個、検討盤の表が3個である
- 影響が最も大きい組み合わせは、P2×E1 と P2×E2 である。失敗した編集が盤に残っていて、後の編集の保存を待っている間に、同じ棋譜を開き直す操作、または棋譜を閉じる操作を実行すると、後の保存も失敗した場合に、2つの編集が、通知を表示しないで失われる
- G2 から開始して、`GameProvider` で、移動した後の `cursor` または `branchPlan` を検査するテストは、G2×E6 と G2×E19 の2つだけである。`totalMovesFollowsCursor.test.tsx` は、G2 からの E3 から E8 も実行するが、検査するのは最後の手数の一致だけである。分岐の計画と、たどった変化の選択を、誤って使用するコードは、G2 だけで結果が変わる（不変条件2）
- 「仕様なし」の組み合わせは10個である。分岐メニューで別の項目に切り替えた場合の、後の手数の選択（G1×E9、G1×E10、G2×E9、G2×E10）、保存を待っている間の名前の変更（P1×E18、P2×E18）、保存が完了しない場合（P1×E11、P1×E12、P1×E13、P1×E19）である
- 不変条件3（現在の位置より後の計画を破棄してよい条件）を、現在のコードは満たしていない
- 保存を待っている間に名前を変更した場合の動作は、コードの読み取りで確認していて、再現していない
- 次に実施する作業は、作成するテストが37件、決定する事項が5件、画面で動作確認する事項が2件である

## 状態（棋譜）

| ID  | 名前           | 条件式                           | 値を設定する箇所             |
| --- | -------------- | -------------------------------- | ---------------------------- |
| G0  | 棋譜がない     | `state.jkf === null`             | `reset_state` と初期値       |
| G1  | 後の計画がない | 計画に `te > tesuu` の選択がない | 「分岐の計画を書き込む経路」 |
| G2  | 後の計画がある | 計画に `te > tesuu` の選択がある | 「分岐の計画を書き込む経路」 |

- G1 と G2 は、`state.jkf` が `null` ではない状態である。G1 と G2 を区別する値は、`state.branchPlan` の中の、手数（`te`）が `state.cursor.tesuu` より大きい選択の有無である。列挙型はない。G0、G1、G2 は、この文書だけの名前である
- `state.cursor.forkPointers` は、現在の局面までにたどった変化の選択（`te <= tesuu`）だけを保持する。`state.branchPlan` は、たどった選択に加えて、現在の位置より後の選択も保持する。`te` に上限はない。手順の末尾より後の `te` の選択が残る場合があり、その場合も G2 である
- 2つの値は構造が同じなので、型で区別する。`state.branchPlan` の型は `BranchPlan` である。分岐の計画を付けたカーソルの型は `PlannedCursor` である。2つの型の値を作成できる関数は、`asBranchPlan` と `plannedCursorFrom` だけである。`cursor.forkPointers` を計画として渡すコードは、型エラーになる
- 2つの値が異なるのは、`te > tesuu` の部分だけである。2つの値を誤って使用した不具合は、現在の位置より後の行を操作した場合だけ発生する
- G1 は、カーソルが本譜にあるという意味ではない。3手目で変化を選択して、その位置にカーソルがある場合は、`te > tesuu` の選択がないので G1 である。この場合に、盤は変化の局面を表示している。G1 が表すのは、現在の位置より後に、進む予定の変化がないことだけである
- G2 は利用者の1つの操作では到達しない。後の手数の変化を選択する操作と、前の手数に戻る操作の、2つが必要である。戻る操作で、`cursor.forkPointers` から `te > tesuu` の選択がなくなり、`mergeBranchPlan` が、なくなった選択を計画に残す。G2 の動作を確認する場合は、2つ目の操作まで実行する
- `applyCursor` の引数に `te > tesuu` の選択を渡すと、1回の呼び出しで G2 になる。画面のコードの4か所の呼び出しは `te > tesuu` の選択を渡さない
- 棋譜のファイルの状態は「状態（ディスク）」に、検討盤の状態は「状態（検討盤）」に記載している

## イベント（棋譜）

| ID  | 名前                             | 発生元                                   |
| --- | -------------------------------- | ---------------------------------------- |
| E1  | 棋譜を盤に表示する               | `GameFileTreeBridge`（`loadGame`）       |
| E2  | 棋譜を閉じる                     | `GameFileTreeBridge`（`resetGame`）      |
| E3  | 1手進む                          | 利用者（`nextMove`）                     |
| E4  | 1手戻る                          | 利用者（`previousMove`）                 |
| E5  | 開始局面に移動する               | 利用者（`goToStart`）                    |
| E6  | 最後の手に移動する               | 利用者（`goToEnd`）                      |
| E7  | 行の手数に移動する               | 利用者（`goToIndex`）                    |
| E8  | 指定した位置に移動する           | 利用者（`applyCursor`）                  |
| E9  | 分岐メニューの「本譜」を押す     | 利用者（`KifuStreamList`）               |
| E10 | 分岐メニューの変化を押す         | 利用者（`KifuStreamList`）               |
| E11 | 指し手を指す                     | 利用者（`makeMove`）                     |
| E12 | コメントを保存する               | 付箋（`setCommentsByCursor`）            |
| E13 | 変化を入れ替える、削除する       | 利用者（`swapBranches`、`deleteBranch`） |
| E14 | 保存が失敗する                   | `persistIfPossible` の `Err`             |
| E15 | ワークスペースが変わる           | `FileTreeProvider`                       |
| E16 | 棋譜を盤に表示できない           | `loadGame` の中の例外                    |
| E17 | 編集が失敗する                   | 編集の関数の例外                         |
| E18 | 開いている棋譜の名前の変更と移動 | ファイルツリー（`renameLoadedPath`）     |
| E19 | 棋譜の情報を保存する             | 利用者（`rewriteHeader`）                |
| E20 | 対局の記録が届く                 | `GameRecordBridge`（`showRecordedJkf`）  |

- E3、E4、E5、E6 の発生元は、手の移動のバー（`src/widgets/game-board/ui/GameControls.tsx`）と、手の移動のキー（`useKifuNavigationKeys`）である。キーの操作は `docs/spec/screens/app-layout.md` の「棋譜の中の移動」に記載している
- E7 の発生元は棋譜の指し手の一覧の行のクリックである。E8 の発生元は局面検索のヒットを開く処理（`usePositionHitNavigation`）、`TrendView`、分岐メニュー（`KifuStreamList`）である
- E9 と E10 では、`resolveForkSelection` が次の操作を選択する。押した項目が、分岐の計画で選択済みの項目の場合は、E7（`goToIndex`）を実行する。別の項目の場合は、E8（`applyCursor`）を実行する。比較する値は `PlannedCursor` から取得する。`KifuCursor` を渡すコードは型エラーになる
  - テスト: `src/widgets/kifu-stream/lib/__tests__/cursorSelection.test.ts` の「選択済みの変化をもう一度押したら移動だけ」「別の変化を押したらその変化のカーソルになる」「「本譜」を押したら本譜のカーソルになる」
- E12 はコメントの付箋の自動の保存と、付箋を閉じる操作で発生する。自動の保存は、入力が停止して900ミリ秒が経過した時点で実行する
- E14 は、E11、E12、E13、E19 が開始した保存で、`persistIfPossible` が `Err` を返した場合である。原因は3つある。`persistence` がない場合、`persistence` のパスが `state.loadedAbsPath` と異なる場合、`persistence.save` が失敗した場合である
- E15 では、`FileTreeProvider` が、新しいワークスペースのフォルダ（`rootDir`）と、開いている棋譜のパス（`activeKifuPath`）を比較する
- E16 は構文解析できた JKF から `KifuPlayer` を作成できなかった場合だけである。検出する処理は `loadGame` の中の `buildPlayer` の呼び出しである
- E17 は、保存を開始する前に、編集の関数が例外を送出した場合である。存在しない変化を指定した入れ替えと削除、棋譜にない手へのコメントの書き込み、終局の後の局面での指し手が該当する
- E20 は、対局の間に、盤が記録先の棋譜を表示している場合だけ発生する
- 駒の選択（`selectSquare`、`selectHand`）は、`cursor`、`branchPlan`、`jkf` を変更しないので、イベントにしない。成ることができる指し手を選択した場合の動作は、「成りの選択を待っている間の動作」に記載している
- E14 と E17 の失敗は `state.error` に格納して、編集の関数の戻り値でも返す。`state.error` を読み取るコードはテスト以外にない。戻り値を画面に表示する場所は3つである。コメントの付箋（`KifuCommentNote`）、変化の削除の確認（`useBranchDeleteConfirm`）、棋譜の情報のダイアログ（`KifuHeaderModal`）である。盤で指し手を指した場合の失敗と、変化の入れ替えの失敗は、画面に表示しない
- `state.error` を `null` にする処理は `clear_error` を送る5か所（`navigate`、`runWrite`、`loadGame`、`applyCursor` の先頭と、公開している `clearError`）と、4つの action（`game_loaded`、`navigated`、`jkf_replaced`、`reset_state`）である
- 条件が成立しなくなるイベントは、E2、E15、E16、E18 である。E2 と E15 では、盤の棋譜がなくなる。E16 では、ファイルツリーが開いている棋譜と、盤の棋譜が、別の棋譜になる。E18 では、棋譜のパスが変わる
- 値を変更しないで初期化し直すイベントは、同じファイルを開き直す E1 と、G0 での E2 である。どちらも `state.boardSeq` を1増やす
- 処理の途中の利用者の操作は保存を待っている間の E1 から E13、E18、E19 である。保存を待っている間も、盤は手の移動と指し手を受け付ける。棋譜の指し手の一覧が無効にする操作は、`docs/spec/screens/kifu-stream.md` の「保存を待っている間の操作」に記載している。保存を待っている間の動作は、「遷移（ディスク）」に記載している
- 処理の失敗は E14、E16、E17 である

## 遷移（棋譜）

テストは、指定がない場合は `src/entities/game/model/__tests__/providerOperations.test.tsx` にある。指定がないテストは、保存が成功する `persistence` を `GameProvider` に渡して実行する。

### G0（棋譜がない）

- E1: `jkf`、`cursor`、`loadedAbsPath` に、新しい棋譜、開始局面のカーソル、棋譜のパスを格納する。`branchPlan` を空にする。`boardSeq` を1増やして、`loadFailedAbsPath`、`error`、`trial`、`promotionAsk` を `null` にする。G1 に遷移する
  - テスト: `src/entities/game/model/__tests__/provider.test.tsx` の「読み込めた棋譜は state に入り、カーソルは開始局面」「読み込めた棋譜があれば真」「次に載せられたら宛先は消え、回数は戻らない」
- E2: G0 のまま。`boardSeq` を1増やして、`loadFailedAbsPath` を `null` にする。`loadFailedSeq` と `blockingWrites` は変更しない。`GameFileTreeBridge` は、開いている棋譜のパス、JKF、形式のどれかがない場合に `resetGame` を呼び出す。マウントした時点でも呼び出す
  - テスト: `src/entities/game/model/__tests__/provider.test.tsx` の「棋譜を閉じたら宛先は消えるが、回数は戻らない」、`src/app/providers/bridges/__tests__/gameFileTreeBridgeClose.test.tsx` の「形式が分からない棋譜は載せず、盤を空ける」。`boardSeq` が増えることは検査していない
- E3、E4、E5、E6、E7、E8、E9、E10、E11: 発生しない。棋譜がない間は、盤と指し手の一覧を表示しない（`docs/spec/screens/app-layout.md` の「棋譜を開いていない場合の画面」）。関数を呼び出した場合も、`state.jkf` がないので、何も変更しない
  - テスト: 「棋譜が無ければ何もしない」。`selectSquare` を呼び出した場合だけを検査する
- E12、E13: 何も変更しないで、成功を返す。`runWrite` は、`state.jkf` がない場合に、編集の関数を実行しない
  - テスト: 「棋譜が無ければ読みも書きも空で返す」「%s は棋譜が無ければ何もせず成功を返す」
- E14: G1 または G2 で開始した保存が、E2 の後に失敗した場合に発生する。`state.jkf` が、保存しようとした棋譜と異なるので、`error` を設定しないで、棋譜も戻さない。G0 のまま
  - テスト: `src/entities/game/model/__tests__/reducer.test.ts` の「書こうとした棋譜がもう別物なら、失敗を積まない」「置いた棋譜がもう別物なら戻さない」。`state.jkf` が別の棋譜の場合を検査する。`state.jkf` が `null` の場合のテストはない
- E15: G0 で、ファイルツリーに開いている棋譜があるのは、E16 の後だけである。その棋譜が新しいワークスペースの外にある場合は、`FileTreeProvider` が棋譜を閉じて、E2 と同じ動作になる。G0 のまま。テストなし
- E16: G0 のまま。`error` に原因を、`loadFailedAbsPath` に棋譜のパスを格納して、`loadFailedSeq` を1増やす。`loadGame` は `Err` を返す。`GameFileTreeBridge` が、モーダルの通知を表示する
  - テスト: `src/entities/game/model/__tests__/provider.test.tsx` の「盤に載せられない棋譜は state に入れず、理由を error に残す」「載せられなかった宛先と、その回数を残す」「読み込みに失敗したら偽のまま」、`src/app/providers/bridges/__tests__/gameFileTreeBridge.test.tsx` の「盤に載せられなければ、どのファイルかを添えて出す」「前の棋譜が無くても嘘にならない本文にする」
- E17: 発生しない。`runWrite` は、`state.jkf` がない場合に、編集の関数を実行しない
- E18: 発生しない。`GameFileTreeBridge` は、盤に表示できた棋譜の JKF の参照を保持している場合だけ、`renameLoadedPath` を呼び出す。呼び出した場合も、`path_renamed` は、`state.jkf === null` の場合に何も変更しない（`src/entities/game/model/__tests__/reducer.test.ts` の「盤に何も載っていなければ受けない」）
- E19: 何も変更しないで、成功を返す。E12 と同じで、`runWrite` が編集の関数を実行しない。テストなし
- E20: 発生しない。`GameRecordBridge` は、`state.loadedAbsPath` が記録先の棋譜のパスと同じ場合だけ、`showRecordedJkf` を呼び出す

### G1、G2（棋譜がある）

G1 と G2 で動作が同じイベントである。E9 と E10 を除いて、テストは G1 から開始する。G2 から開始するテストはない。

- E1: 棋譜、カーソル、パスを、新しい棋譜の値にする。カーソルは開始局面になる。前の棋譜の計画は破棄して、`branchPlan` を空にする。`boardSeq` を1増やす。G1 に遷移する。同じファイルを開き直した場合も、同じ動作である
  - テスト: `src/app/providers/bridges/__tests__/gameFileTreeBridgeRename.test.tsx` の「別の棋譜を開いたときは載せ直す」、`src/entities/game/model/__tests__/provider.test.tsx` の「別の棋譜を載せたら別の値になる」
- E2: `initialGameState` の値に戻す。`blockingWrites` と `loadFailedSeq` は変更しない。`boardSeq` を1増やす。G0 に遷移する
  - テスト: `src/entities/game/model/__tests__/reducer.test.ts` の「棋譜を閉じたとき、どの欄が初期値へ戻りどれが残るかを全部固定する」「棋譜を閉じても、走っている書き込みの本数は持ち越す」、`src/entities/game/model/__tests__/provider.test.tsx` の「閉じたら偽に戻る」、`src/app/providers/bridges/__tests__/gameFileTreeBridgeClose.test.tsx` の「盤を空ける」
- E9、E10: 押した項目が、分岐の計画で選択済みの項目の場合は、E7 と同じ動作である。別の項目の場合は、押した手数（`te`）に移動して、`te` の選択を置き換える（E8）。別の項目を押した場合に、`te` より後の選択を残すかどうかは、仕様なし。現在の動作は、`resolveForkSelection` が `te` より後の選択を削除した後に、`mergeBranchPlan` が、移動する前の計画から `te` より後の選択を戻す。切り替えた後の手順にない変化を指す選択、または別の変化を指す選択が、計画に残る
  - テスト: `src/widgets/kifu-stream/ui/__tests__/kifuStreamOperations.test.tsx` の「変化を選ぶと、その変化へ降りたカーソルを渡して閉じる」「選ばれている本譜を押すと、その手へ動くだけ」、`src/widgets/kifu-stream/lib/__tests__/cursorSelection.test.ts` の「押した te より先の計画は戻り値から落ちる」。`useGame` をモックにして、`applyCursor` と `goToIndex` に渡した引数を検査する。`GameProvider` で実行した後の `branchPlan` を検査するテストはない
- E15: 開いている棋譜が、新しいワークスペースの外にある場合は、`FileTreeProvider` が棋譜を閉じて（`kifu_closed`）、`GameFileTreeBridge` が `resetGame` を呼び出す。E2 と同じ動作で、G0 に遷移する。棋譜が新しいワークスペースの中にある場合は、何も変更しない。ファイルツリーの取得の成否は判定に使用しない
  - テスト: `src/entities/file-tree/model/__tests__/workspaceGuard.test.tsx` の「新しいルートの外に出た棋譜は、ツリーの取得が失敗しても閉じる」「新しいルートが前のルートの親なら、棋譜は開いたまま」「名前の先頭が一致するだけの兄弟ディレクトリは、中に入っていない」。検査するのは `activeKifuPath` までである。ワークスペースの変更から `resetGame` の呼び出しまでを、1つのテストで検査するテストはない
- E16: 状態は変わらない。前の棋譜、カーソル、計画、`loadedAbsPath` が残る。`error` に原因を、`loadFailedAbsPath` に表示できなかった棋譜のパスを格納して、`loadFailedSeq` を1増やす。`GameFileTreeBridge` が、モーダルの通知を表示する。画面の表示は `docs/spec/screens/app-layout.md` の「棋譜を盤に表示できなかった場合」に記載している
  - テスト: `src/app/providers/bridges/__tests__/gameFileTreeBridge.test.tsx` の「載っている棋譜から載せられない棋譜へ切り替えたときに出す」、`src/app/providers/bridges/__tests__/gameFileTreeBridgeRename.test.tsx` の「盤に載らなかった棋譜を改名しても、前の棋譜の宛先は動かない」
- E17: 棋譜、カーソル、計画は変わらない。`error` に原因を格納して、`Err` を返す。`blockingWrites` は、編集を開始する前の値に戻る
  - テスト: 「%s の指定が棋譜に無ければ、理由を返して書き込みを閉じる」「棋譜に無い手へは書かず、直し方を返す」。終局の後の局面での指し手のテストはない
- E18: `loadedAbsPath` だけを、新しいパスにする。棋譜、カーソル、計画、`boardSeq` は変わらない。棋譜を読み込み直さない
  - テスト: `src/entities/game/model/__tests__/reducer.test.ts` の「宛先だけを張り替え、棋譜・カーソル・計画は動かさない」「盤の中身が入れ替わった回数は進めない」「宛先が変わらないなら同じ state を返す」、`src/app/providers/bridges/__tests__/gameFileTreeBridgeRename.test.tsx` の「宛先だけが新しいパスへ移る」「見ている手数が戻らない」

### G1（後の計画がない）

- E3: 現在たどっている手順を1手進む。G1 のまま。手順の末尾では state を変更しない
  - テスト: 「1手ずつ進めて戻す」「端では state を作り直さない」
- E4: 1手戻る。戻る前の手数に変化の選択がある場合は、`mergeBranchPlan` がその選択を計画に残して、G2 に遷移する。選択がない場合は G1 のまま。開始局面では state を変更しない
  - テスト: 「1手ずつ進めて戻す」「端では state を作り直さない」。G2 に遷移する場合の `branchPlan` を検査するテストはない
- E5: 開始局面に移動する。`cursor.forkPointers` が空ではない場合は、たどった選択の全部が計画に残り、G2 に遷移する。空の場合は G1 のまま
  - テスト: 「終端の手数は分岐の進路に沿う」「端では state を作り直さない」。計画が残ることは、`view.totalMoves` の値で検査する
- E6: 現在たどっている手順の最後の手に移動する。G1 のまま。最後の手では state を変更しない
  - テスト: 「端では state を作り直さない」
- E7: 行の手数（`n`）に移動する。`n < tesuu` で、`n` より後に、たどった変化の選択がある場合は、G2 に遷移する。該当しない場合は G1 のまま
  - テスト: 「進めた局面の手番、手、コメント、SFEN を映す」、`src/entities/game/model/__tests__/provider.test.tsx` の「局面を動かしても同じ値のまま」。2つとも、後の手数に移動する場合である。G2 に遷移する場合のテストはない
- E8: 指定した位置に移動する。同じ位置を指定した場合も、`navigated` を送る。計画は3つの値から作成する。移動した後の `cursor.forkPointers`、移動する前の計画のうち、移動した後の手数より後の選択、引数のうち、移動した後の手数より後の選択である。前の手数に移動して、移動した先より後に、たどった変化の選択がある場合は、G2 に遷移する。引数に `te > tesuu` の選択がある場合も、G2 に遷移する。`buildPlayer` が例外を送出した場合は、`error` に原因を格納して、移動しない
  - テスト: 「選んだ変化の線を進路として辿る」。引数に `te > tesuu` の選択を渡して G2 になる場合を検査する。前の手数に移動して G2 になる場合と、例外の場合のテストはない
- E11: 指し手を棋譜に追加して、1手進む。次の手と同じ指し手の場合は、追加しないで進む。既存の変化の最初の手と同じ指し手の場合は、その変化に進む。次の手がある局面で、どの手とも異なる指し手の場合は、新しい変化を追加する。G1 のまま。`moveGate` が拒否した指し手は追加しないで、駒の選択を解除する
  - テスト: 「行ける升を押すと指し、棋譜へ積む」「選んだ持ち駒を空いている升へ打つ」「`moveGate` が断った駒打ちは積まず、選択を解く」
- E12: 局面を移動しないで、コメントを棋譜に書き込む。本文が同じ場合は、書き込まない。G1 のまま。`isLoading` を真にしない
  - テスト: 「局面を動かさなくても本文が変われば書く」「本文が同じなら書かない」「書いた後も、いま辿っている変化を進路に残す」、`src/entities/game/model/__tests__/persistGuard.test.tsx` の「コメントの保存は棋譜一覧を止めない」
- E13: 棋譜を変更して、カーソルを編集の結果から作成し直す。G1 のまま。同じ候補どうしの入れ替えは書き込まない。保存の間は `isLoading` を真にする
  - テスト: 「候補を入れ替えて保存する」「同じ候補どうしの入れ替えは書かない」「見ている変化を消すと、カーソルは残った線へ移る」「保存を待っている間は「操作中」を立てる」
- E14: 局面を移動する編集（E11、E13）の保存が失敗した場合は、棋譜、カーソル、計画を、編集の前の値に戻す。局面を移動しない編集（E12、E19）の保存が失敗した場合は、棋譜だけを戻す。どちらの場合も、`error` に失敗の文を格納して、`Err` を返す。`state.jkf` が、保存しようとした棋譜と異なる場合は、`error` を設定しないで、何も戻さない
  - テスト: 「入れ替えの保存に失敗したら、棋譜もカーソルも戻す」「書けなかったら、書き換える前のヘッダへ戻して理由を返す」、`src/entities/game/model/__tests__/persistGuard.test.tsx` の「書き込みに失敗したら、置き換える前の棋譜へ戻す」「コメントの保存が失敗しても、待っている間に進めた手数は戻さない」、`src/entities/game/model/__tests__/reducer.test.ts` の「棋譜・カーソル・計画をまとめて戻す」「局面を動かさなかった書き込みでは、カーソルも計画も戻さない」「置いた棋譜がもう別物なら戻さない」「error は消さない」
- E19: 棋譜の情報の変更を、書き込む時点のメモリの棋譜に適用して、保存する。局面は移動しない。G1 のまま。保存の間は `isLoading` を真にする
  - テスト: 「呼んだ時点の棋譜にヘッダを当てて書き、局面を動かさない」「書いている間は isLoading を立てる」
- E20: 盤の棋譜を対局の記録に置き換える。カーソルが本譜の最後の手にある場合と、`followTip` が真の場合は、新しい本譜の最後の手に移動する。該当しない場合は、同じ位置に残る。同じ位置が新しい棋譜にない場合は、新しい本譜の最後の手に移動する。G1 のまま。`boardSeq`、`trial`、`error` は変更しない。`state.loadedAbsPath` が記録先の棋譜のパスと異なる場合と、新しい棋譜から `KifuPlayer` を作成できない場合は、何も変更しない
  - テスト: `src/entities/game/model/__tests__/showRecordedJkf.test.tsx` の「本譜の最後の手に居れば、新しい最後の手へ進む」「遡って見ている盤は、同じ位置に留まる」「変化を見ている盤は、本譜の手が増えても変化に留まる」「載せた直後に先端を追わせると、本譜の最後の手へ着く」「盤の中身の入れ替わりとして数えない」「盤が別の棋譜を開いていれば何もしない」「組めない棋譜は出さない」

### G2（後の計画がある）

- E3: 計画に `tesuu + 1` 手目の選択がある場合は、その変化に進む。ない場合は、現在たどっている手順を1手進む。進んだ後に `te > tesuu` の選択が残る場合は G2 のまま、残らない場合は G1 に遷移する。計画が指す変化が棋譜にない場合の動作は、「分岐の計画を読み取る場所」に記載している
  - テスト: `src/entities/kifu/lib/__tests__/advanceWithPlan.test.ts` の「計画どおり変化に降りると、降りた forkIndex を返す」。1手進む関数だけを検査する。`GameProvider` で、進んだ後の `cursor` と `branchPlan` を検査するテストはない
- E4: 1手戻る。戻る前の手数の選択も計画に残る。G2 のまま。テストなし
- E5: 開始局面に移動する。計画は変わらない。G2 のまま。テストなし
- E6: 計画に従って、手順の最後の手に移動する。移動した後に `te > tesuu` の選択が残らない場合は、G1 に遷移する。手順の末尾より後の `te` の選択が計画にある場合は、G2 のまま
  - テスト: 「選んだ変化の線を進路として辿る」。移動した後の `cursor` を検査する。移動した後の `branchPlan` は検査していない
- E7: 行の手数（`n`）に移動する。計画の `te <= n` の選択に従って進む。移動した後に、`n` より後の手数の選択が残る場合は G2 のまま、残らない場合は G1 に遷移する。テストなし
- E8: 指定した位置に移動する。計画は G1 の E8 と同じ3つの値から作成する。移動する前の計画のうち、移動した後の手数より後の選択は、移動した先の手順にその変化があるかどうかを確認しないで、残す
  - テスト: `src/entities/kifu/model/__tests__/cursor.test.ts` の「カーソルより先の計画は持ち越す」「overridePlan もカーソルより先だけ効く」「overridePlan は同じ te で prevPlan に勝つ」。`mergeBranchPlan` だけを検査する。`GameProvider` で G2 から実行するテストはない
- E11、E12、E13: 棋譜の変更は G1 と同じである。計画は編集の後の `cursor.forkPointers` の複製にするので、現在の位置より後の計画を破棄する。G1 に遷移する。テストなし
- E14: 局面を移動する編集（E11、E13）の保存が失敗した場合は、計画も編集の前の値に戻すので、編集の前の状態に戻る。局面を移動しない編集（E12、E19）の保存が失敗した場合は、計画を戻さない。E12 と E19 は、保存を開始する時点で後の計画を破棄しているので、保存が成功しても失敗しても、後の計画は失われる
  - テスト: `src/entities/game/model/__tests__/reducer.test.ts` の「棋譜・カーソル・計画をまとめて戻す」「局面を動かさなかった書き込みでは、カーソルも計画も戻さない」。`GameProvider` で G2 から実行するテストはない
- E19: 局面は移動しない。現在の位置より後の計画を破棄して、G1 に遷移する
  - テスト: 「カーソルより先で選んだ変化の計画は消える」
- E20: G1 の E20 と同じ位置に移動する。移動した後の `te > tesuu` の計画は、新しい棋譜にその変化があるかどうかを確認しないで、残す。テストなし

## 状態（ディスク）

| ID  | 名前                         | 条件式           | 値を設定する箇所      |
| --- | ---------------------------- | ---------------- | --------------------- |
| P0  | `persistence` がない         | `!persistence`   | `GamePersistenceGate` |
| P1  | メモリとファイルが一致する   | state に値がない | state に値がない      |
| P2  | メモリとファイルが一致しない | state に値がない | state に値がない      |

- `persistence` は、`GameProvider` が受け取る値で、棋譜のファイルのパス（`absPath`）と、保存の関数（`save`）の組である。`GamePersistenceGate` が、ファイルツリーの `activeKifuPath` と `kifuFormat` の両方がある場合だけ作成する
  - テスト: `src/app/providers/__tests__/providerGates.test.tsx` の「開いている棋譜が無ければ保存先を渡さない」「形式が分からなければ保存先を渡さない」
- `GameFileTreeBridge` は、`activeKifuPath`、JKF、`kifuFormat` の3つがある場合だけ、`loadGame` を呼び出す。現在の構成では、盤に棋譜がある状態（G1、G2）で P0 になる経路はない。P0 の項目のうち、E1、E11、E12、E13、E14、E16、E19 は、`GameProvider` に `persistence` を渡さないテストだけが実行する
- P1 と P2 を区別する値は、state にない。`state.error` は、次の操作で `null` になる。保存に失敗した後に操作を続けている状態を、後から判定する方法はない
- P2 は、保存が失敗した場合に、必ず発生する状態ではない。失敗した編集の後に、別の編集を実行していて、後の編集の保存を待っている間だけ発生する。メモリの棋譜を元に戻す処理（`jkf_restored`）は、`state.jkf` が、保存しようとした棋譜と異なる場合に、何も変更しないためである。後の保存が完了すると、成功した場合も失敗した場合も、P1 に遷移する
- 棋譜を変更する操作はメモリの棋譜を先に更新してから、保存する。保存を待っている間は、メモリの棋譜とファイルの内容が一致しない。この文書は保存を待っている間を、状態にしない。保存を待っている間に発生したイベントの動作は、保存を開始した時点の状態の項目に記載する
- `persistIfPossible` は、`persistence` のパスが `state.loadedAbsPath` と異なる場合に、書き込まない。パスが異なるのは、E16 の後である。盤に前の棋譜を表示したまま、`persistence` だけが表示できなかった棋譜のファイルを指す
  - テスト: `src/entities/game/model/__tests__/persistGuard.test.tsx` の「宛先が別のファイルを指している間は書かない」「前の棋譜のときに掴んだ関数でも、次の棋譜の中身を前の棋譜のファイルへ書かない」
- 対局の間に、盤が記録先の棋譜を表示している場合は、`GamePersistenceGate` が作成した保存の関数が書き込まないで `Err` を返す（`docs/spec/features/game-play.md` の「対局中の盤」）
  - テスト: `src/app/providers/__tests__/providerGates.test.tsx` の「記録先を開いている間は、書かずに断る」「記録先でない棋譜は普段どおり書く」

## イベント（ディスク）

| ID  | 名前                             | 発生元                     |
| --- | -------------------------------- | -------------------------- |
| E1  | 棋譜を盤に表示する               | 「イベント（棋譜）」に記載 |
| E2  | 棋譜を閉じる                     | 「イベント（棋譜）」に記載 |
| E11 | 指し手を指す                     | 「イベント（棋譜）」に記載 |
| E12 | コメントを保存する               | 「イベント（棋譜）」に記載 |
| E13 | 変化を入れ替える、削除する       | 「イベント（棋譜）」に記載 |
| E14 | 保存が失敗する                   | 「イベント（棋譜）」に記載 |
| E15 | ワークスペースが変わる           | 「イベント（棋譜）」に記載 |
| E16 | 棋譜を盤に表示できない           | 「イベント（棋譜）」に記載 |
| E18 | 開いている棋譜の名前の変更と移動 | 「イベント（棋譜）」に記載 |
| E19 | 棋譜の情報を保存する             | 「イベント（棋譜）」に記載 |
| E20 | 対局の記録が届く                 | 「イベント（棋譜）」に記載 |

- E3 から E10 は棋譜を変更しないので、ディスクの表のイベントにしない。E17 は保存を開始する前の失敗で、メモリの棋譜もファイルも変更しないので、ディスクの表のイベントにしない
- 条件が成立しなくなるイベントは、E16 と E18 である。どちらも、`persistence` のパスが変わる
- 値を変更しないで初期化し直すイベントは、同じファイルを開き直す E1 である
- 処理の途中の利用者の操作は保存を待っている間の E1、E2、E11、E12、E13、E18、E19 である
- 処理の失敗は E14 と E16 である。保存が完了しない場合は、P1 の E11 の項目に記載している

## 遷移（ディスク）

テストは、指定がない場合は `src/entities/game/model/__tests__/persistGuard.test.tsx` にある。

### P0（`persistence` がない）

- E1: P0 のまま。`loadGame` は `persistence` を使用しない
  - テスト: `src/entities/game/model/__tests__/provider.test.tsx` の「読み込めた棋譜は state に入り、カーソルは開始局面」
- E2、E15: P0 のまま。メモリの棋譜を破棄する。ファイルは変わらない
  - テスト: `src/entities/game/model/__tests__/provider.test.tsx` の「閉じたら偽に戻る」。E2 だけを検査する
- E11、E12、E13、E19: メモリの棋譜を更新した後に、`persistIfPossible` が `Err` を返して、E14 が発生する。ファイルには書き込まない
  - テスト: `src/entities/game/model/__tests__/providerOperations.test.tsx` の「盤で指した手は戻り、失敗を残す」。E11 だけを検査する
- E14: `error` に「保存先が決まっていません」を格納して、メモリの棋譜を編集の前の値に戻す。P0 のまま
  - テスト: `src/entities/game/model/__tests__/providerOperations.test.tsx` の「盤で指した手は戻り、失敗を残す」
- E16: P0 のまま。メモリの棋譜とファイルは変わらない
  - テスト: `src/entities/game/model/__tests__/provider.test.tsx` の「盤に載せられない棋譜は state に入れず、理由を error に残す」
- E18、E20: 発生しない。`GameFileTreeBridge` と `GameRecordBridge` が `renameLoadedPath` と `showRecordedJkf` を呼び出すのは、ファイルツリーから開いた棋譜を、盤に表示している場合だけである。その場合は `persistence` がある

### P1、P2（`persistence` がある）

P1 と P2 で動作が同じイベントである。テストは P1 から開始する。

- E16: メモリの棋譜とファイルは変わらない。`persistence` のパスだけが表示できなかった棋譜のパスになる。この後の E11、E12、E13、E19 では、`persistIfPossible` が、`error` に「保存先が切り替わったため書き込みを中止しました」を格納して `Err` を返し、メモリの棋譜を元に戻す。盤の棋譜の内容を、表示できなかった棋譜のファイルに書き込むことはない。前の棋譜を開き直す（E1）と、書き込める状態に戻る
  - テスト: 「宛先が別のファイルを指している間は書かない」、`src/app/providers/bridges/__tests__/gameFileTreeBridgeRename.test.tsx` の「盤に載らなかった棋譜を改名しても、前の棋譜の宛先は動かない」
- E18: `state.loadedAbsPath` と `persistence` のパスが新しいパスになる。メモリの棋譜は読み込み直さないので、名前を変更する前の編集は、メモリに残る。この後の保存は新しいパスに書き込む。保存を待っている間に名前を変更した場合は、仕様なし。現在の動作は、実行中の保存が変更する前のパスに書き込んで、変更する前の名前のファイルを作成する。`path_renamed` は、実行中の書き込みの数（`blockingWrites`）を確認しない。Rust の `atomic_write` は、書き込み先のファイルがない場合に、ファイルを作成する
  - テスト: `src/app/providers/bridges/__tests__/gameFileTreeBridgeRename.test.tsx` の「改名の前に書いた編集が盤に残る」「改名のあとに書いても、改名の前の編集を落とした内容を保存しない」「改名した先へ書ける」。保存を待っている間に名前を変更するテストはない
- E20: メモリの棋譜を対局の記録に置き換える。`persistence.save` を呼び出さない。記録先のファイルに書き込むのは、`GameRecordProvider` だけである（`docs/spec/features/game-play.md` の「記録先の棋譜の内容」）。P2 で発生した場合は、保存していない編集がなくなる
  - テスト: `src/entities/game/model/__tests__/showRecordedJkf.test.tsx` の「保存しない」

### P1（メモリとファイルが一致する）

- E1: P1 のまま。メモリの棋譜を、ファイルから読み取った棋譜にする。保存を待っている間に発生した場合は、実行中の保存は、前の棋譜の内容を、前の棋譜のファイルに書き込む。実行中の保存が失敗した場合は、`state.jkf` が保存しようとした棋譜と異なるので、`error` を設定しないで、棋譜も戻さない。失敗は編集の関数の戻り値だけで返る
  - テスト: `src/entities/game/model/__tests__/reducer.test.ts` の「棋譜を読み込み直しても、走っている書き込みの本数は持ち越す」「書こうとした棋譜がもう別物なら、失敗を積まない」。保存を待っている間に `loadGame` を実行する順序を、`GameProvider` で検査するテストはない
- E2、E15: メモリの棋譜を破棄する。ファイルは変わらない。保存を待っている間に発生した場合は、E1 と同じで、実行中の保存は続く
  - テスト: `src/entities/game/model/__tests__/reducer.test.ts` の「棋譜を閉じても、走っている書き込みの本数は持ち越す」
- E11、E12、E13、E19: メモリの棋譜を先に更新して、`persistence.save` を呼び出す。成功した場合は P1 のまま。失敗した場合は E14 が発生する。同じファイルへの書き込みは呼び出した順に、1つずつ Rust に送る（`saveKifuToFile`）。保存が完了しない場合は、仕様なし。現在の動作は同じファイルへの後の書き込みを送らない。E11、E13、E19 では、`isLoading` が真のまま残る
  - テスト: 「宛先と読み込んでいる棋譜が同じなら書く」、`src/entities/kifu/api/__tests__/write.test.ts` の「同じファイルへの書き込みは、前の書き込みが返ってから送る」「前の書き込みが失敗しても、次の書き込みは送る」「別のファイルへの書き込みは待たない」。保存が完了しない場合のテストはない
- E14: `error` に失敗の文を格納して、メモリの棋譜を編集の前の値に戻す。P1 のまま。保存を待っている間に別の編集を実行して、`state.jkf` が保存しようとした棋譜と異なる場合は、`error` を設定しないで、棋譜も戻さない。失敗した編集がメモリに残り、P2 に遷移する。棋譜を戻さなかったことは、編集の関数の戻り値に含まれない。待っている間の別の編集が先に失敗した場合は、保存を待っている編集を残す
  - テスト: 「書き込みに失敗したら、置き換える前の棋譜へ戻す」「分岐の削除に失敗したら、消える前の棋譜へ戻す」、`src/entities/game/model/__tests__/reducer.test.ts` の「置いた棋譜がもう別物なら戻さない」「書こうとした棋譜がもう別物なら、失敗を積まない」。P2 に遷移する順序は、「P1×E14: 2つの保存が続けて失敗したら、どちらの編集も残さない」「1つ目の保存を待っている間に2つ目が先に失敗したら、1つ目の編集を残す」

### P2（メモリとファイルが一致しない）

- E1: メモリの棋譜を、ファイルから読み取った棋譜に置き換える。P1 に遷移する。実行中の保存は続く。実行中の保存が失敗した場合は、保存していない編集が通知を表示しないで失われる。テストなし
- E2、E15: メモリの棋譜を破棄する。`reset_state` は、保存を実行しない。実行中の保存は続く。実行中の保存が失敗した場合は、保存していない編集が失われる。入力中のコメントの動作は `docs/spec/screens/kifu-stream.md` の「指し手のコメント」に記載している。テストなし
- E11、E12、E13、E19: メモリの棋譜の全体を保存する。成功した場合は、保存していなかった編集もファイルに書き込むので、P1 に遷移する。失敗した場合は E14 が発生する。保存が完了しない場合の動作は、P1 の項目に記載している。テストなし
- E14: 続けて失敗した編集を全部取り消して、最初に失敗した編集の前の棋譜に戻す。P1 に遷移する。取り消す編集の1つでも局面を移動していた場合は、カーソルと計画も、最初に失敗した編集の前の値に戻す
  - テスト: 「P1×E14: 2つの保存が続けて失敗したら、どちらの編集も残さない」「2つの指し手の保存が続けて失敗したら、指す前の局面に戻す」「指し手の保存と、その局面のコメントの保存が続けて失敗したら、指す前の局面に戻す」「コメントの保存と、その後に指した手の保存が続けて失敗したら、指す前の局面に戻す」

## 状態（検討盤）

| ID  | 名前   | 条件式                           | 値を設定する箇所             |
| --- | ------ | -------------------------------- | ---------------------------- |
| T0  | 棋譜盤 | `state.trial === null`           | `gameReducer` の5つの action |
| T1  | 検討盤 | `state.trial` が `null` ではない | `trial_updated`              |

- T0 と T1 は棋譜の表の G1 と G2 から独立している。G0 では、盤に局面がないので、T1 にならない
- `state.trial` に値を格納する action は `trial_updated` だけである。`state.trial` を `null` にする action は5つである。`trial_exited`、`navigated`、`game_loaded`、`reset_state` と、`restoreCursor` が真の `jkf_restored` である
- T1 の間は `view` の盤の局面の値（`pieces`、`lastMove`、`currentTurn`、`currentSfen`）と、進めるかどうか、戻れるかどうか（`canGoForward`、`canGoBackward`）を、検討盤で選択している行から作成する。棋譜の位置の値（手数、指し手の表記、コメント）は、棋譜の値のままである
- `state.trial` は、元の局面（`origin`）、行（`rows`）、選択している行の番号（`selected`）、局面を編集しているかどうか（`rearranging`）を保持する
- T1 の間は棋譜の指し手の一覧（`KifuStreamList`）を表示しないで、検討盤の指し手の一覧（`TrialList`）を表示する
- 検討盤が終了する条件の一覧は、`docs/spec/features/trial-board.md` の「検討盤が終了する条件」に記載している。この文書の検討盤の表は状態とイベントの全部の組み合わせを記載する

## イベント（検討盤）

| ID                | 名前                             | 発生元                        |
| ----------------- | -------------------------------- | ----------------------------- |
| `enterTrial`      | 検討盤に入る                     | 利用者（`useEnterTrial`）     |
| `passTurn`        | 手番を渡す                       | 利用者（`usePassTurn`）       |
| `toggleRearrange` | 局面の編集を開始、終了する       | 利用者（`RearrangeButton`）   |
| `rearrangeTo`     | 編集した局面を適用する           | 利用者（`useTrialRearrange`） |
| `selectTrialRow`  | 検討盤の行を選択する             | 利用者（`TrialList`）         |
| `exitTrial`       | 棋譜盤に戻る                     | 利用者と、対局の開始          |
| E1                | 棋譜を盤に表示する               | 「イベント（棋譜）」に記載    |
| E2                | 棋譜を閉じる                     | 「イベント（棋譜）」に記載    |
| E3                | 1手進む                          | 「イベント（棋譜）」に記載    |
| E4                | 1手戻る                          | 「イベント（棋譜）」に記載    |
| E5                | 開始局面に移動する               | 「イベント（棋譜）」に記載    |
| E6                | 最後の手に移動する               | 「イベント（棋譜）」に記載    |
| E7                | 行の手数に移動する               | 「イベント（棋譜）」に記載    |
| E8                | 指定した位置に移動する           | 「イベント（棋譜）」に記載    |
| E9                | 分岐メニューの「本譜」を押す     | 「イベント（棋譜）」に記載    |
| E10               | 分岐メニューの変化を押す         | 「イベント（棋譜）」に記載    |
| E11               | 指し手を指す                     | 「イベント（棋譜）」に記載    |
| E12               | コメントを保存する               | 「イベント（棋譜）」に記載    |
| E13               | 変化を入れ替える、削除する       | 「イベント（棋譜）」に記載    |
| E14               | 保存が失敗する                   | 「イベント（棋譜）」に記載    |
| E15               | ワークスペースが変わる           | 「イベント（棋譜）」に記載    |
| E16               | 棋譜を盤に表示できない           | 「イベント（棋譜）」に記載    |
| E17               | 編集が失敗する                   | 「イベント（棋譜）」に記載    |
| E18               | 開いている棋譜の名前の変更と移動 | 「イベント（棋譜）」に記載    |
| E19               | 棋譜の情報を保存する             | 「イベント（棋譜）」に記載    |
| E20               | 対局の記録が届く                 | 「イベント（棋譜）」に記載    |

- 検討盤だけのイベントの ID は関数の名前である。`src/entities/game/model/__tests__/trialBoard.test.tsx` のテストの名前が、関数の名前で組み合わせを指定しているためである
- `enterTrial` の発生元は手の移動のバーの「検討盤」のボタンと、操作 `trial.enter` である。対局中は、`useEnterTrial` が `enterTrial` を呼び出さない
- `exitTrial` の発生元は手の移動のバーのボタン（`TrialToggleButton`）、検討盤の指し手の一覧（`TrialList`）、操作 `trial.exit`、`useEndTrialOnGameStart` である。`useEndTrialOnGameStart` は、対局を開始した時点で `exitTrial` を呼び出す
- `toggleRearrange` の発生元は `RearrangeButton`、操作 `trial.rearrange`、局面を編集している間の Escape キー（`useRearrangeEscape`）である。Escape キーは駒を選択していない場合に、局面の編集を終了する
- `rearrangeTo` は、局面を編集している間に、盤または駒台を押した場合に発生する
- 条件が成立しなくなるイベントは、E1、E2、E15 である。検討盤の元の局面がある棋譜が、別の棋譜になるか、なくなる
- 値を変更しないで初期化し直すイベントは、T1 での `enterTrial` である
- 処理の途中の利用者の操作は保存を待っている間の `enterTrial` である。動作は T1 の E14 に記載している
- 処理の失敗は E14、E16、E17 である。`passTurn` が例外を送出した場合は、`state.error` に原因を格納して、`state.trial` を変更しない

## 遷移（検討盤）

テストは、指定がない場合は `src/entities/game/model/__tests__/trialBoard.test.tsx` にある。

### T0（棋譜盤）

- `enterTrial`: 現在の局面（`view.currentSfen`）を元の局面にして、T1 に遷移する。行は元の局面の1行だけである。棋譜のカーソルは変わらない。駒の選択を解除する。局面がない場合は、何も変更しない
  - テスト: 「一覧は元の局面の行だけで、盤も棋譜の位置もそのまま」
- `passTurn`: 何も変更しない
  - テスト: 「T0×passTurn: 棋譜盤では手番を渡せない」
- `toggleRearrange`: 何も変更しない
  - テスト: 「T0×toggleRearrange: 棋譜盤では何もしない」
- `rearrangeTo`、`selectTrialRow`: 発生しない。`useTrialRearrange` は、局面を編集している間だけ `rearrangeTo` を呼び出す。`TrialList` は、T1 の間だけ表示する。関数を呼び出した場合も、何も変更しない
- `exitTrial`: 何も変更しない。`useEndTrialOnGameStart` は、T0 でも `exitTrial` を呼び出す。テストなし
- E1、E2、E3、E4、E5、E6、E7、E8、E9、E10、E11、E12、E13、E14、E15、E16、E17、E18、E19、E20: 棋譜の表とディスクの表のとおりに動作する。`state.trial` は `null` のままである
  - テスト: 棋譜の表とディスクの表に記載したテストは、T0 で実行する

### T1（検討盤）

- `enterTrial`: 何も変更しない
  - テスト: 「T1×enterTrial: 検討盤にいる間にもう一度入っても、行は変わらない」
- `passTurn`: 選択している行の局面の手番を入れ替える。手番を入れ替える前の行を全部削除して、手番を入れ替えた局面を0行目にする。手番の側の玉に王手がかかっている場合は、何も変更しない。局面を編集している間も実行できて、編集は続く。T1 のまま
  - テスト: 「駒の配置と持ち駒はそのままで手番だけが入れ替わり、棋譜の位置は動かない」「指した手の後で渡すと、それまでの行は消え、渡した後の局面が0行目になる」「手番の側の玉に王手がかかっていると何もしない（AC-T5）」「T1×passTurn: 2回続けて渡すと局面は渡す前と同じで、0行目は「元の局面」に戻る」「置き直している間も手番を渡せる。置き直しは続く」
- `toggleRearrange`: `trial.rearranging` を反転して、駒の選択を解除する。T1 のまま。局面を編集している間は、盤を押しても、指し手を指さない
  - テスト: 「押すたびに入り切りし、掴んでいた駒は離れる」「置き直している間は盤を押しても指さず、合法手の升も出さない（AC-T7）」「置き直しを終えると、また指せる。指した手は1行目から足される」
- `rearrangeTo`: `trial.rearranging` が真の場合だけ動作する。局面が変わる場合は、編集する前の行を全部削除して、編集した局面を0行目にする。局面が変わらない場合は、行を変更しないで、駒の選択だけを更新する。T1 のまま
  - テスト: 「置き直した局面から一覧をやり直し、0行目は「変えた局面」。手数の欄は選んでいた行のまま」「局面が変わらない押下（掴むだけ）では一覧をやり直さない」「置き直していないときの rearrangeTo は何もしない」
- `selectTrialRow`: 指定した行を選択する。T1 のまま
  - テスト: 「途中の行で指すと、その行より後は消えて新しい行に置き換わる」。指し手を指す前の操作として実行する。行の選択だけを検査するテストはない
- `exitTrial`: `state.trial` を `null` にして、駒の選択を解除する。T0 に遷移する。盤は検討盤に入る前の棋譜の局面を表示する。局面の編集も終了する
  - テスト: 「T1×exitTrial: 棋譜盤に戻り、盤は入る前の棋譜の局面」「T1×exitTrial: 検討盤を終えると、置き直しも終わる」
- E1: T0 に遷移する。確認を表示しない。同じ棋譜を開き直した場合も、同じ動作である
  - テスト: 「T1×E1: 棋譜が盤に載ると確認なしに終わる（同じ棋譜を開き直すときも）」
- E2、E15: T0 に遷移する
  - テスト: 「T1×E2: 棋譜を閉じると終わる」。E15 から開始するテストはない
- E3、E4、E5、E6: 検討盤の行の選択を移動する。棋譜のカーソルは変わらない。最初の行より前と、最後の行より後には移動しない。駒の選択を解除する。T1 のまま
  - テスト: 「◀ ▶ ◀◀ ▶▶ は一覧の中を動き、棋譜の位置は動かない」「行が変わると掴んでいた駒は離れる」
- E7、E9、E10、E13: 発生しない。T1 の間は棋譜の指し手の一覧を表示しない。`goToIndex` を呼び出した場合は、`navigated` が `state.trial` を `null` にする
- E8: T0 に遷移してから、指定した位置に移動する。`navigated` が `state.trial` を `null` にする
  - テスト: 「T1×E8: 棋譜の位置を動かす操作は検討盤を終えてから効く」
- E11: 指し手を、検討盤の行に追加する。棋譜には追加しないで、保存も実行しない。`moveGate` は使用しない。選択している行が最後の行ではない場合は、後の行を削除してから追加する。T1 のまま
  - テスト: 「指した手は検討盤の行になり、棋譜には積まず保存もしない」「途中の行で指すと、その行より後は消えて新しい行に置き換わる」「続けて指した手は手順として書かれ「同」が付く」
- E12: T1 のまま。`jkf_replaced` は `state.trial` を変更しない
  - テスト: 「T1×E12: コメントの保存では続く」
- E14: 局面を移動する編集（E11、E13）の保存が失敗した場合は、`jkf_restored` が `state.trial` を `null` にして、T0 に遷移する。保存を待っている間に検討盤に入った場合に発生する。局面を移動しない編集（E12、E19）の保存が失敗した場合は、T1 のまま
  - テスト: 「T1×E14: 保存を待つ間に入った検討盤は、保存が落ちて棋譜が巻き戻ると終わる」。T1 のままの場合のテストはない
- E16: T1 のまま
  - テスト: 「T1×E16: 棋譜を載せられなかったときは続く」
- E17、E19: T1 のまま。`set_error` と `jkf_replaced` は `state.trial` を変更しない。テストなし
- E18: T1 のまま
  - テスト: 「T1×E18: 改名・移動では続く」
- E20: `recorded_jkf_shown` は `state.trial` を変更しない。対局を開始した時点で、`useEndTrialOnGameStart` が `exitTrial` を呼び出して T0 に遷移するので、対局の記録が届く時点では T0 である
  - テスト: `src/features/trial-board/model/__tests__/trialHooks.test.tsx` の「進行が %s になると棋譜盤に戻す」。`useGame` をモックにして、`exitTrial` の呼び出しを検査する。T1 で `recorded_jkf_shown` を送るテストはない

## 成りの選択を待っている間の動作

成りの選択の画面の動作は `docs/spec/screens/board.md` の「成りの選択」に記載している。この節は選択を取り消す条件の一覧を記載する。条件の ID は N1 から N8 である。テストは、指定がない場合は `src/widgets/game-board/ui/__tests__/boardInput.test.tsx` にある。

- 成るかどうかを選択できる指し手を `selectSquare` で選択すると、指し手を指さないで、`state.promotionAsk` に格納する（`promotion_asked`）。値がある間は、盤の升を押しても、`selectSquare` を呼び出さない
  - テスト: 「成りを聞いている間は、盤を押しても選択も局面も動かない」
- 取り消す条件は `gameReducer` の中の `boardChanged` の1か所で判定する。action を適用した後の state で、`cursor.tesuuPointer` または `trial` が、適用する前の値と異なる場合に、`state.promotionAsk` を `null` にする。`game_loaded` と `reset_state` は値を比較しないで `null` にする
- `gameReducer` は、局面の SFEN を保持しない。局面が同じでも、`cursor.tesuuPointer` が変わる場合は、取り消す

条件と結果は、次の8つである。

- N1: `answerPromotion` を呼び出す。`state.promotionAsk` を `null` にして、指し手を指す。指し手を追加する対象は回答した時点の `state.trial` で決定する。T1 の場合は検討盤の行に、T0 の場合は棋譜に追加する。棋譜への書き込みが失敗して、棋譜を元に戻した場合も、`state.promotionAsk` は `null` のままである
  - テスト: 「選んだ手が棋譜に書けずに戻っても、選択肢は消す」、`src/entities/game/model/__tests__/providerOperations.test.tsx` の「成りの指定を手へ渡す」、`src/entities/game/model/__tests__/reducer.test.ts` の「答えたら降ろし、待っていなければ同じ state を返す」
- N2: 手の移動（E3 から E8）と指し手（E11）で、局面が変わる。取り消す。先に指した指し手の保存が失敗して、局面を元に戻す場合（E14）も、取り消す
  - テスト: 「成りを聞いている間に局面が動いたら、選択肢と選択を消す」。E14 の場合のテストはない
- N3: 変化の入れ替えと削除（E13）で、現在の位置までにたどった変化の番号が変わる。局面が同じでも、取り消す。現在の位置より後の変化だけを変更した場合は、`cursor.tesuuPointer` が変わらないので、残る
  - テスト: 「聞いている間に分岐を入れ替えると、局面が同じでも選択肢を消す（手の位置の書き方が替わる）」。残る場合のテストはない
- N4: 対局の記録が届く（E20）。カーソルが移動した場合だけ、取り消す。テストはない
- N5: 検討盤に入る、棋譜盤に戻る、検討盤の行を移動する、手番を渡す、局面の編集を開始する。5つとも、取り消す。回答した時点で指し手を追加する対象が、指し手を選択した時点の対象と異なるためである
  - テスト: 「成りを聞いている間に検討盤に入ったら、選択肢と選択を消し、棋譜に手を書かない（AC-T13）」「検討盤で成りを聞いている間に棋譜盤に戻ったら、選択肢を消し、検討盤に入り直さない」「成りを聞いている間に検討盤の行が変わったら、選択肢と選択を消す」「成りを聞いている間に置き直しを始めたら、選択肢を閉じて手は指さない」、`src/entities/game/model/__tests__/reducer.test.ts` の「載せ直しと、検討盤の出入り・更新で捨てる」。手番を渡す操作のテストはない
- N6: 棋譜を盤に表示する（E1）、棋譜を閉じる（E2）。取り消す
  - テスト: 「聞いている間に別の棋譜が載ったら、選択肢を消し、新しい棋譜に手を積まない」、`src/entities/game/model/__tests__/reducer.test.ts` の「棋譜を閉じたとき、どの欄が初期値へ戻りどれが残るかを全部固定する」
- N7: コメントの保存（E12）、棋譜の情報の保存（E19）。残る。局面が変わらないためである。保存が失敗して、棋譜だけを元に戻す場合も、残る
  - テスト: 「聞いている間にコメントを保存しても、局面が同じなら選択肢は残り、選ぶと手とコメントの両方が残る（#999）」、`src/entities/game/model/__tests__/reducer.test.ts` の「駒の選択を解いても、局面が同じ棋譜の置き換えでも残る」。E19 のテストはない
- N8: 駒の選択の解除、駒台の駒の選択、盤の外を押す操作。残る
  - テスト: `src/entities/game/model/__tests__/reducer.test.ts` の「駒の選択を解いても、局面が同じ棋譜の置き換えでも残る」

## 分岐の計画を書き込む経路

`state.branchPlan` を設定する経路は W0 から W10 の11個である。

- W0: E2（`reset_state`）。空にする
- W1: E1（`game_loaded`）。`cursor.forkPointers` を複製する。カーソルは開始局面なので、空になる
- W2: E3、E4、E5、E6、E7（`navigate` が送る `navigated`）。`mergeBranchPlan(nextCursor, branchPlan)` で作成する。現在の位置より後の計画が残る
- W3: E8（`applyCursor` が送る `navigated`）。`mergeBranchPlan(nextCursor, branchPlan, cursor.forkPointers)` で作成する。現在の位置より後の計画が残る
- W4: E11、E12、E19（`edit` が送る `jkf_replaced`）。`asBranchPlan([...nextCursor.forkPointers])` で作成する。現在の位置より後の計画を破棄する
- W5: E13 の入れ替え（`swapBranches` が送る `jkf_replaced`）。W4 と同じ式で作成する
- W6: E13 の削除（`deleteBranch` が送る `jkf_replaced`）。W4 と同じ式で作成する
- W7: E14（`restoreCursor` が真の `jkf_restored`）。編集の前の計画に戻す
- W8: E14（`restoreCursor` が偽の `jkf_restored`）。計画を変更しない
- W9: E18（`path_renamed`）。計画を変更しない
- W10: E20（`recorded_jkf_shown`）。`mergeBranchPlan(cursor, state.branchPlan)` で作成する。現在の位置より後の計画が残る

経路の補足は次のとおりである。

- `mergeBranchPlan` は、3つの値から計画を作成する。`te <= tesuu` の範囲はカーソルの `forkPointers` だけから取得する。`te > tesuu` の範囲は前の計画と、3つ目の引数（`overridePlan`）から取得する。同じ `te` の選択が両方にある場合は、3つ目の引数の選択を使用する
  - テスト: `src/entities/kifu/model/__tests__/cursor.test.ts` の「カーソル以下の範囲は cursor が勝ち、計画側は無視される」「カーソルより先の計画は持ち越す」「overridePlan もカーソルより先だけ効く」「overridePlan は同じ te で prevPlan に勝つ」
- E9 と E10 は、選択済みの項目を押した場合は W2、別の項目を押した場合は W3 である
- W3 の3つ目の引数に、`te > tesuu` の選択を渡す呼び出しは画面のコードにない。`TrendView` は、空の `forkPointers` を渡す。`KifuStreamList` は、`descendTo` が、押した `te` より後の選択を削除して、`te` の選択だけを追加する。`usePositionHitNavigation` は、`cursorFromLite` が `te <= tesuu` の選択だけを残す
- W4、W5、W6 は、`te > tesuu` の計画を、条件なしで破棄する。コメントを1つ保存すると、選択していた後の変化の予定がなくなり、最後の手数の表示が現在たどっている手順の手数に変わる。W8 でも戻さないので、コメントの保存は成功しても失敗しても、後の計画を失う。`docs/spec/screens/kifu-stream.md` の「実装していない動作」に記載している
- W5 と W6 では、棋譜が変わって、計画が指す変化がなくなる場合がある。現在は、なくなった変化を指す選択と、残っている変化を指す選択を区別しないで、全部を破棄している

## 分岐の計画を読み取る場所

`state.branchPlan` を読み取る場所は R1 から R6 の6個である。数えているのは、`state.branchPlan` を読み取る場所で、手順をたどる実装の数ではない。計画に従って手順をたどる実装は、`advanceWithPlan` の1つである。

- R1: `leafTesuuOfPlan` が `computeLeafTesuu` に渡す。`view.totalMoves` に使用する。棋譜にない変化を指す選択を破棄する
  - テスト: `src/entities/kifu/lib/__tests__/leafTesuu.test.ts` の「計画が指す変化が実在しなければ捨てて線を進む」「線の末尾より先に計画が残っていても throw しない」
- R2: `goToIndex` が `gotoPath` に渡す。`te <= index` の選択だけを使用する。棋譜にない変化を指す選択を、検査しないで `KifuPlayer` の `goto` に渡す。テストはない
- R3: `nextMove` が `advanceWithPlan` に渡す。次の1手で進む変化に使用する。棋譜にない変化を指す選択を破棄する
  - テスト: `src/entities/kifu/lib/__tests__/advanceWithPlan.test.ts` の「計画が実在しない変化を指せば捨てて線を進み、forkIndex は null」
- R4: `goToEnd` が `advanceToLeafWithPlan` に渡す。最後の手までの手順に使用する。棋譜にない変化を指す選択を破棄する
  - テスト: `src/entities/kifu/lib/__tests__/advanceWithPlan.test.ts` の「計画どおり降りた変化の末尾まで」「上限を超える線では throw する」
- R5: `KifuStreamList` が、開始局面からの計画（`planFromStart`）を作成して、行を作成する処理（`buildStreamRows`）に渡す。行の並び、選択の表示、分岐メニューの項目に使用する。棋譜にない変化を指す選択を破棄する
  - テスト: `src/entities/game/lib/__tests__/streamRows.test.ts` の「行が言う選択は、実際に降りた分岐だけ」「計画が壊れていてもレンダを落とさない」
- R6: `KifuStreamList` が、`planFromStart` を `descendTo` に渡す。分岐メニューの選択と、コメントの書き込み先に使用する。押した `te` より前の選択を、検査しないで `applyCursor` に渡す
  - テスト: `src/widgets/kifu-stream/lib/__tests__/cursorSelection.test.ts` の「押した te より手前の壊れた計画は持ち越す」。`applyCursor` を実行した結果を検査するテストはない

R2 と R6 が渡した選択は、`KifuPlayer` の `goto` が処理する。`goto` は、変化の番号が `forks` の数以上の選択を無視して、現在たどっている手順を進む。`goto` が例外を送出する場合は2つである。変化の番号が、負の値、または整数ではない値の場合と、選択の `te` の手が、たどっている手順にない場合である。`navigate` と `applyCursor` は例外を `state.error` に格納して、移動しない。`state.error` を読み取るコードがないので、画面には何も表示しない。分岐メニューの項目を押した場合は、先にメニューを閉じるので、メニューが閉じるだけで、盤も選択の表示も変わらない。この状態から復帰する操作はない。

### `advanceWithPlan` が計画を使用しない場合

`advanceWithPlan` が計画の選択を使用しない場合は3つで、結果は2種類である。

- 変化の番号が、0以上の整数ではない場合は、選択を破棄して、現在たどっている手順を1手進む
- 変化の番号が `forks` の数以上で、`forkAndForward` が `false` を返す場合は、選択を破棄して、現在たどっている手順を1手進む
  - テスト: `src/entities/kifu/lib/__tests__/advanceWithPlan.test.ts` の「計画が実在しない変化を指せば捨てて線を進み、forkIndex は null」「変化の中で計画を捨てたときは、本譜ではなく変化の続きを進む」
- 手順の続きがない場合は、`forward` を呼び出さないで、1手も移動しない
  - テスト: `src/entities/kifu/lib/__tests__/advanceWithPlan.test.ts` の「線の末尾より先に計画が残っていても throw せず、1手も動かない」「葉では進まない」

現在たどっている手順は本譜とは限らない。盤で再生できない指し手が手順にある場合は、`forward` が例外を送出する。`navigate` は、例外を `state.error` に格納して、移動しない。

## 不変条件

1. `te <= cursor.tesuu` の範囲で、`state.branchPlan` と `state.cursor.forkPointers` は一致する。`mergeBranchPlan` は、この範囲をカーソルの `forkPointers` だけから取得する。`jkf_replaced` と `game_loaded` は `cursor.forkPointers` を複製する。`reset_state` は、両方を空にする。`path_renamed` は、どちらも変更しない。W0 から W10 の全部の経路がこの条件を満たす。一致しない場合は、盤が表示している局面と、指し手の一覧の選択の表示が、同じ手数で異なる
   - テスト: `src/entities/kifu/model/__tests__/cursor.test.ts` の「カーソル以下の範囲は cursor が勝ち、計画側は無視される」、`src/entities/game/model/__tests__/totalMovesFollowsCursor.test.tsx` の「局面をどう動かしても、終端の手数はカーソルから降りた値と一致する」。2つ目のテストは E3 から E8 を無作為な順序で実行して、開始局面から計画に従って進んだ最後の手数と、カーソルから計画に従って進んだ最後の手数が、同じであることを検査する
2. 分岐メニューが選択済みとして表示する項目と、押した時点で選択済みと判定する項目は、押すことができる項目の範囲で一致する。判定は分岐の計画の値を使用する（`resolveForkSelection`）。選択の表示は、`buildStreamRows` が実際に進んだ変化から作成する。2つが異なるのは、計画が棋譜にない変化を指す場合だけである。棋譜にない変化はメニューの項目にないので、どの項目を押しても、`applyCursor` を実行する。判定に `cursor.forkPointers` を使用する誤りは不変条件1によって、G1 では結果が同じになり、G2 だけで結果が異なる。G1 だけのテストではこの誤りを検出できない
   - テスト: `src/widgets/kifu-stream/lib/__tests__/cursorSelection.test.ts` の「行のチェックと食い違う計画は、押せる選択肢のどれとも一致しない」「計画がまったく無ければ「本譜」は移動だけ」
3. 現在の位置より後の計画を破棄してよいのは、棋譜が変わって、計画が指す変化がなくなった場合だけである。**現在のコードはこの条件を満たしていない**。W4、W5、W6 は、コメントの保存と、指し手を指す操作でも、後の計画を全部破棄する
   - テスト: `src/entities/game/model/__tests__/providerOperations.test.tsx` の「カーソルより先で選んだ変化の計画は消える」。現在の動作を検査するテストである。条件を満たす修正をした時点で、期待する値を変更する
4. 計画の選択は、棋譜にその変化があるかどうかを検査しないで、保持する。計画を書き込む経路（W0 から W10）は、変化の番号を検査しない。検査するのは読み取る場所で、`advanceWithPlan` を使用する4つ（R1、R3、R4、R5）が、棋譜にない変化を指す選択を破棄する。R2 と R6 は検査しない

## 設計の判断

- たどった変化（`state.cursor.forkPointers`）と、進む予定の変化（`state.branchPlan`）を、別の値で保持する。前の手数に戻った後も、指し手の一覧が選択していた変化の手順を表示して、進む操作が同じ変化に進むためである。2つの値を型で区別する理由は、構造が同じ値を誤って渡すコードを、型エラーにするためである
- 棋譜を変更する操作はメモリの棋譜を先に更新して、保存が失敗した場合に元に戻す（楽観的更新）。棋譜は保存した値をファイルから読み込み直せるので、`docs/rules/common.md` の「副作用」の規則で、楽観的更新にできる
- `jkf_restored` と `write_failed` は、`state.jkf` が、保存しようとした棋譜と同じ場合だけ、state を変更する。保存を待っている間に実行した、別の編集と、別の棋譜の読み込みを、元に戻す処理が上書きしないためである
- 元に戻す棋譜は、最後に保存できた棋譜ではなく、失敗した編集を順に取り消した棋譜にする（`withEarlierFailures`）。最後に保存できた棋譜に戻すと、前の保存を待っている間に、後の保存が先に失敗した場合に、まだ失敗していない前の編集も盤からなくなるためである
- 局面を移動しない編集の保存が失敗した場合は、カーソルと計画を戻さない（W8）。戻すと、保存を待っている間に進めた手数も、編集の前の位置に戻るためである
- E15 で、棋譜を閉じる判定に、ファイルツリーの取得の成否を使用しない。取得が成功した場合だけ閉じる構成では、取得が失敗した場合に、`activeKifuPath` と `persistence` が、前のワークスペースのファイルを指したまま残り、前のワークスペースのファイルに書き込むためである。新しいワークスペースが、前のワークスペースの親のフォルダである場合は、棋譜を開いたままにする
- E16 を検出する処理は `loadGame` の中の、`buildPlayer` の呼び出しの1行である。戻り値を使用しないので、この行を削除しても、型の検査と lint はエラーにしない。`src/entities/game/model/__tests__/provider.test.tsx` の「盤に載せられない棋譜は state に入れず、理由を error に残す」が、この行を検査する
- E16 の失敗は、`loadGame` の戻り値を `GameFileTreeBridge` が受け取って、通知する。`GameFileTreeBridge` が戻り値を使用しなくても、型の検査はエラーにしないので、`src/app/providers/bridges/__tests__/gameFileTreeBridge.test.tsx` が検査する
- `state.loadFailedAbsPath` を `null` にするのは、E1 と E2 だけである。`state.loadFailedSeq` は、失敗のたびに1増やして、戻さない。棋譜の表示を待っているコード（`usePositionHitNavigation`）が、要求した時点の `loadFailedSeq` と比較して、自分の要求が失敗したかどうかを判定する。回数を比較しない構成では、前の失敗が残っている状態で同じ棋譜を要求した場合に、実行中の読み込みを、失敗と判定する
  - テスト: `src/entities/game/model/__tests__/provider.test.tsx` の「載せられなかった宛先と、その回数を残す」「次に載せられたら宛先は消え、回数は戻らない」「棋譜を閉じたら宛先は消えるが、回数は戻らない」
- E18 で、棋譜を読み込み直さない。読み込み直すと、開いた時点のファイルの内容が盤に戻る。その後に保存すると、名前を変更する前の編集がない内容を、新しいパスに書き込む
- E18 と E1 を区別するのは、`GameFileTreeBridge` である。前回盤に表示した JKF の参照を保持して、ファイルツリーの JKF が同じ参照の場合は、`renameLoadedPath` でパスだけを変更する。`entities/game` はファイルツリーの JKF を参照しないで、`entities/file-tree` は盤を参照しないので、区別できるコードは `GameFileTreeBridge` だけである
- `GameFileTreeBridge` が JKF の参照を保持するのは、盤に表示できた場合だけである。表示できなかった場合も保持すると、次の名前の変更で、盤に残っている前の棋譜の内容を、新しい名前のファイルに書き込む。JKF の参照が名前の変更で変わらないことと、別の棋譜を開くと変わることは、`src/entities/file-tree/model/__tests__/activeKifuReferenceIdentity.test.ts` が検査する
- G0 で E18 を無視する処理は、`gameReducer` にある。`state.loadedAbsPath` は、盤に表示している棋譜のパスである。棋譜を表示していない状態で値があると、ファイルツリーの行が、開き直しを省略する（`canSkipReopen`）
- E18 で、`state.boardSeq` を増やさない。`boardSeq` は、盤の棋譜が別の棋譜になった回数である。`boardSeq` で判定するコードは5つある。`useResetOrientationOnKifuChange` は、盤の向きを戻す。`KifuStreamList` は、付箋と分岐メニューを閉じる。`useBranchDeleteConfirm` は、削除の確認を閉じる。`KifuCommentNote` は、保存を実行しない。`GameRecordBridge` は、対局の記録を表示し直す。E18 で増やすと、名前の変更で、5つの処理を実行する。どのファイルであるかを判定するコードは、`state.loadedAbsPath` を使用する
  - テスト: `src/widgets/kifu-stream/ui/__tests__/kifuStreamFaces.test.tsx` の「改名・移動では、開いているノートを閉じない」
- コメントの付箋は、付箋を開いた時点の `boardSeq` と、保存する時点の `boardSeq` が同じ場合だけ、保存する。`setCommentsByCursor` は、保存する時点の `state.jkf` に、コメントを書き込む。比較しない構成では、棋譜が別の棋譜になった後に自動の保存を実行した場合に、前の棋譜の本文を、次の棋譜の同じ手数に書き込む
  - テスト: `src/features/kifu-comment-note/ui/__tests__/KifuCommentNote.test.tsx` の「棋譜が差し替わったあとは書かない」「同じ棋譜なら書く」
- E19 は書き込む時点のメモリの棋譜に、変更した項目だけを適用する。棋譜の情報のダイアログは同じファイルに先に開始した書き込みの完了を待ってから（`writesToFileSettled`）、`rewriteHeader` を呼び出す。ダイアログを開いた時点の棋譜の全体を書き込まないので、待っている間に実行したコメントの保存を上書きしない。待っている間に新しく開始した書き込みは、待たない
  - テスト: `src/entities/kifu/api/__tests__/write.test.ts` の「呼んだ時点で走っている同じファイルへの書き込みが、全部返るまで返らない」「別のファイルへの書き込みと、呼んだ後に始まった書き込みは待たない」
- 同じファイルへの書き込みは呼び出した順に、1つずつ Rust に送る（`saveKifuToFile`）。Rust の `atomic_write` は書き込み先ごとに、1つの一時ファイルを使用する。同時に送ると、2つの書き込みが、同じ一時ファイルに書き込む。順序を管理する単位はパスの文字列である。シンボリックリンクとリンク先のように、別のパスで同じファイルを指す2つの書き込みは、順序を管理しない
- 変化の削除の失敗は削除の確認のダイアログの中に表示して、実行のボタンを無効にする。押した時点の指定をもう一度送ると、メモリの棋譜が変わっている場合に、別の変化を指すためである
  - テスト: `src/widgets/kifu-stream/ui/__tests__/kifuStreamOperations.test.tsx` の「失敗したら確認を閉じずに理由を出す」「棋譜が入れ替わったら確認を閉じる」
- 成りの選択を取り消す条件は、action ごとに記載しないで、`gameReducer` の `boardChanged` の1か所で判定する。判定する値は盤に表示する局面を決定する2つの値（`cursor.tesuuPointer` と `trial`）である
- 実行中の書き込みは、真偽値ではなく `blockingWrites` の数で保持する。書き込みは同時に実行される場合があり、先に完了した書き込みが、別の書き込みの実行中に `isLoading` を偽にしないためである
- 移動で分岐の計画の内容が変わらない場合は、`state.branchPlan` の参照を変更しない。指し手の一覧の行と、最後の手数は、計画の参照が変わると、棋譜の全体から作成し直すためである
- 棋譜を変更する関数は、棋譜と保存先のパスの両方を、同じレンダリングの値を保持する `renderedRef` から取得する
- E11 は、追加する手だけに表記の値（`relative`、`same` など）を設定して、棋譜の全体を正規化しない。全体を正規化すると、盤で再生できない手が1つある棋譜では、関係のない局面でも手を追加できなくなるためである
- `restoreCursor` を偽にしてよいのは、変化と指し手の追加と削除を実行しない書き込みだけである。追加または削除を実行すると、戻した棋譜に、カーソルの位置がない場合があるためである
- `loadedAbsPath`、`boardSeq`、`loadFailedAbsPath`、`loadFailedSeq` を変更する action は、`src/__tests__/stateFieldWriters.test.ts` の `WRITERS` が固定する。action を追加または削除した場合は、`src/entities/game/model/` の `types.ts`、`reducer.ts`、`provider.tsx` の `persistIfPossible` と、この文書と、`docs/state-transitions/board-orientation.md` を確認する

## 次に実施する作業

### テストを作成する

「テストなし」の組み合わせと、一部の場合にテストがない組み合わせに、テストを作成する。テストの名前は組み合わせの ID で開始する。

棋譜の表のテストは、指定がない場合は `src/entities/game/model/__tests__/providerOperations.test.tsx` に作成する。

- G0×E19: 「G0×E19: 棋譜が無ければ、棋譜の情報を書き込まないで成功を返す」
- G0×E14: `src/entities/game/model/__tests__/reducer.test.ts` に「G0×E14: 棋譜を閉じた後に保存が失敗しても、state を変更しない」
- G1×E4: 「G1×E4: 変化の中で1手戻ると、戻る前の選択が計画に残る」
- G1×E7: 「G1×E7: 前の手数の行に移動すると、たどった選択が計画に残る」
- G1×E8: 「G1×E8: 前の手数の位置に移動すると、たどった選択が計画に残る」「G1×E8: 移動できない位置を指定すると、移動しないで error に原因を残す」
- G1×E17: 「G1×E17: 終局の後の局面で指すと、棋譜を変更しないで error に原因を残す」
- G2×E3: 「G2×E3: 計画が選択している変化に1手進む」
- G2×E4: 「G2×E4: 1手戻っても、後の計画が残る」
- G2×E5: 「G2×E5: 開始局面に移動しても、計画が変わらない」
- G2×E6: 「G2×E6: 計画の選択を全部たどると、後の計画がなくなる」
- G2×E7: 「G2×E7: 行の手数に移動すると、計画の選択に従って進む」
- G2×E8: 「G2×E8: 前の計画の選択と、引数の選択の両方が残る」
- G2×E11、G2×E12、G2×E13: 現在の動作を検査するテストを作成する。「G2×E11: 指し手を指すと、後の計画がなくなる」「G2×E12: コメントを保存すると、後の計画がなくなる」「G2×E13: 変化を入れ替えると、後の計画がなくなる」。不変条件3を満たす修正をした時点で、期待する値を変更する
- G2×E14: 「G2×E14: 入れ替えの保存が失敗すると、後の計画も編集の前の値に戻る」
- G2×E16: 「G2×E16: 盤に表示できなかった場合は、前の棋譜の計画が残る」
- G2×E20: `src/entities/game/model/__tests__/showRecordedJkf.test.tsx` に「G2×E20: 対局の記録が届いても、後の計画が残る」
- G1×E15: `src/app/providers/bridges/__tests__/gameFileTreeBridgeClose.test.tsx` に「G1×E15: ワークスペースの外になった棋譜は、盤からなくなる」。`FileTreeProvider`、`GameFileTreeBridge`、`GameProvider` を、モックにしないで実行する
- G0×E15: 作成しない。G0 では、E15 の動作は E2 と同じで、G0 の E2 のテストが検査する
- G1×E9、G1×E10、G2×E9、G2×E10: 「決定する」の1件目を決定した後に、`GameProvider` で実行するテストを作成する

ディスクの表のテストは `src/entities/game/model/__tests__/persistGuard.test.tsx` に作成する。P2 は、2つの保存を待っている状態で、1つ目の保存を失敗させて作成する。

- P2×E1: 「P2×E1: 同じファイルを開き直しても、実行中の保存は続く」
- P2×E2: 「P2×E2: 棋譜を閉じても、実行中の保存は続く」
- P2×E11: 「P2×E11: 次の保存が成功すると、保存していなかった編集もファイルに書き込む」
- P1×E1: 「P1×E1: 保存を待っている間に別の棋譜を表示しても、実行中の保存は前の棋譜のファイルに書き込む」
- P2×E12、P2×E13、P2×E19: 作成しない。E11 と同じ関数（`replaceJkf`）で保存するので、P2×E11 のテストが検査する
- P2×E15: 作成しない。E15 の動作は E2 と同じである
- P1×E18、P2×E18: 「決定する」の2件目を決定した後に作成する
- P1×E11、P1×E12、P1×E13、P1×E19 の、保存が完了しない場合: 「決定する」の3件目を決定した後に作成する

検討盤の表のテストは `src/entities/game/model/__tests__/trialBoard.test.tsx` に作成する。

- T0×`exitTrial`: 「T0×exitTrial: 棋譜盤では何もしない」
- T1×`selectTrialRow`: 「T1×selectTrialRow: 行を選択すると、盤はその行の局面を表示する」
- T1×E14: 「T1×E14: コメントの保存が失敗しても、検討盤は続く」
- T1×E17: 「T1×E17: 編集が失敗しても、検討盤は続く」
- T1×E19: 「T1×E19: 棋譜の情報の保存では続く」
- T1×E20: 「T1×E20: 対局の記録が届いても、検討盤の行は変わらない」

成りの選択のテストは `src/widgets/game-board/ui/__tests__/boardInput.test.tsx` に作成する。

- N2: 「N2: 先に指した手の保存が失敗して局面が戻ると、選択を取り消す」
- N3: 「N3: 現在の位置より後の変化を入れ替えても、選択は残る」
- N4: 「N4: 対局の記録が届いてカーソルが移動すると、選択を取り消す」
- N5: 「N5: 手番を渡すと、選択を取り消す」
- N7: 「N7: 棋譜の情報を保存しても、選択は残る」

分岐の計画を読み取る場所のテストは、`src/entities/game/model/__tests__/providerOperations.test.tsx` に作成する。

- R2: 「R2: 棋譜にない変化を指す選択が計画にあっても、行の手数に移動する」
- R6: 「R6: 押した手数より前に、棋譜にない変化を指す選択があっても、押した変化に移動する」

### 決定する

1. G1×E9、G1×E10、G2×E9、G2×E10: 分岐メニューで別の項目に切り替えた場合に、押した手数より後の選択を、残すか、破棄するか。現在は残る。残った選択が、切り替えた後の手順の、別の変化を指す場合がある
2. P1×E18、P2×E18: 保存を待っている間に、開いている棋譜の名前を変更した場合の動作。現在は変更する前の名前のファイルを作成する。`docs/spec/screens/file-tree.md` の「実装していない動作」に記載している
3. P1×E11、P1×E12、P1×E13、P1×E19: 保存が完了しない場合の動作。現在は同じファイルへの後の書き込みを送らない
4. 不変条件3: E11 と E13 で、現在の位置より後の計画のうち、残す選択の条件。E12 で後の計画が失われることは、`docs/spec/screens/kifu-stream.md` の「実装していない動作」に記載している。推奨する選択肢は、E12（W4）では、`mergeBranchPlan` を使用して後の計画を残すことである。E11 と E13（W5、W6）では、計画を編集の結果に合わせて作成し直すことである
5. G1×E15、G2×E15: ファイルツリーの取得の途中に編集を実行した場合の、処理の順序。テストもない

### 画面で動作確認する

1. P1×E18: 保存を待っている間に、開いている棋譜の名前を変更する。変更する前の名前のファイルが作成されるかどうかを確認する。この動作はコードの読み取りで確認していて、再現していない
2. G2×E9、G2×E10: 後の手数で変化を選択して、前の手数に戻る。前の手数の分岐メニューで、別の項目を押す。指し手の一覧の、後の手数の行と選択の表示を確認する
