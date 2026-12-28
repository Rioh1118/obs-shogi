# 状態遷移表: 盤の向きの初期化

対象は `src/features/board-orientation/model/useResetOrientationOnKifuChange.ts` の `useResetOrientationOnKifuChange` と、`src/features/board-orientation/model/useBoardOrientation.ts` の `useBoardOrientation` である。盤の向きは URL の `pov` が保持する。`useBoardOrientation` は、`pov` を読み取って、切り替える。`useResetOrientationOnKifuChange` は、盤に表示している棋譜が別の棋譜になった場合に、`pov` を初期化する。前回のエフェクトで処理した棋譜を `shownKifuRef` に記録して、`GameProvider` の `state.loadedAbsPath` と `state.boardSeq` と比較する。呼び出すのは `src/app/providers/bridges/BoardOrientationBridge.tsx` の `BoardOrientationBridge` である。初期化の結果は `docs/spec/navigation-map.md` の「盤の向きの初期化」と `docs/spec/screens/app-layout.md` の「盤の向き」に記載している。棋譜の状態は `docs/state-transitions/game.md` に、ファイルツリーの状態は `docs/state-transitions/file-tree.md` に記載している。

確認する動作: `pov` を初期化するのは、盤に表示している棋譜が別の棋譜になった場合だけか。

## 要約

- 組み合わせは36個である。「テストなし」のセルは6個である（B0×E2、B0×E7、B1×E6、B0×E8、B1×E8、B2×E8）。影響が最も大きいのは B2×E8 である。URL の他のパラメータが変わった場合に `pov` を削除しないことを、不変条件1が定めているが、URL の他のパラメータを変更するテストがないためである
- 「仕様なし」のセルはない
- 次に実施する作業は、作成するテストが3件、画面で動作確認する事項が1件である

## 状態

| ID  | 名前                 | 条件式                   | 値を設定する箇所 |
| --- | -------------------- | ------------------------ | ---------------- |
| B0  | 盤に棋譜がない       | 棋譜がない               | `reset_state`    |
| B1  | 先手が手前           | 棋譜があり、`pov` がない | `updateParams`   |
| B2  | 後手が手前           | 棋譜があり、`pov` がある | `updateParams`   |
| B3  | 記録が一致していない | 記録が、現在の値と異なる | reducer          |

- 「棋譜がある」は、`state.loadedAbsPath` が `null` ではないことである。「`pov` がある」は、`params.pov === "gote"` である。`useURLParams` は、URL の `pov` の値が `gote` ではない場合は、`undefined` として扱う
- 「記録」は `shownKifuRef.current` である。記録が現在の値と同じとは、`path` が `state.loadedAbsPath` と同じで、`seq` が `state.boardSeq` と同じことである。B0、B1、B2 の条件は、記録が現在の値と同じことを含める。含めない場合は、棋譜を盤に表示した直後のレンダーが、B1 と B3 の両方に該当する
- B3 は、`loadedAbsPath` または `boardSeq` が変わったレンダーの後、そのレンダーのエフェクトを実行するまでの間だけ成立する。エフェクトは、記録を現在の値に更新するので、実行の後は B0、B1、B2 のどれかである
- `loadedAbsPath` を変更する action は `game_loaded`、`path_renamed`、`reset_state` の3つで、`boardSeq` を変更する action は `game_loaded` と `reset_state` の2つである（`src/entities/game/model/reducer.ts`）。`src/__tests__/stateFieldWriters.test.ts` の「reducer から引いた集合が、期待値と一致する」が、この2つの集合を検査する
- B0 は、ファイルツリーが棋譜を開いている場合（`activeKifuPath` が `null` ではない場合）にも成立する。開いた棋譜を盤に表示できなかった場合である。B0 の条件には、`loadedAbsPath` だけを使用する。このため、B0 でも E2、E6、E7 は発生する
- B0 で `pov` が残る経路が1つある。B2 で、設定の画面からワークスペースを変更すると、`window.location.reload()` を実行する。URL のクエリは残る。この文書の作成では、起動の時点で棋譜を開き直す処理は見つからなかった。盤に棋譜がない状態で `pov` が残り、次に棋譜を盤に表示するまで、この状態が続く。この経路は、実際の画面では確認していない

## イベント

| ID  | 名前                                  | 発生元                |
| --- | ------------------------------------- | --------------------- |
| E1  | 別の棋譜を盤に表示する                | `game_loaded`         |
| E2  | 棋譜を閉じる                          | `reset_state`         |
| E3  | 盤の向きを切り替える                  | `toggle`              |
| E4  | ファイルツリーの選択だけが変わる      | `FileNode` のクリック |
| E5  | 読み込みに失敗して、選択が元に戻る    | `openKifuNode`        |
| E6  | 開いている棋譜をもう一度クリックする  | `FileNode` のクリック |
| E7  | 棋譜の名前の変更、または移動          | `path_renamed`        |
| E8  | `pov` の他の URL のパラメータが変わる | `updateParams`        |
| E9  | 開いた棋譜を盤に表示できない          | `load_failed`         |

- E1 は、`loadGame` が、盤に表示している棋譜と異なるパスで `game_loaded` を dispatch することである。`loadGame` を呼び出すのは `src/app/providers/bridges/GameFileTreeBridge.tsx` の `GameFileTreeBridge` である。同じパスで `game_loaded` を dispatch する場合は E6 である
- E1 では、エフェクトが、記録を更新して、`startPovFor` に棋譜のパスを渡す。戻り値が `undefined` の場合は `pov` を削除して、`"gote"` の場合は `pov` を `gote` にして、`"keep"` の場合は `pov` を変更しない。`pov` が、設定する値と同じ場合は、URL を更新しない。`BoardOrientationBridge` は、`startPovFor` に、`recordStartPov` を呼び出す関数を渡す。戻り値の条件は `docs/spec/navigation-map.md` の「盤の向きの初期化」に記載している
- E2 は、ファイルツリーが `kifu_closed` を dispatch して、`GameFileTreeBridge` が `resetGame` を呼び出すことである。利用者が棋譜を閉じる操作はない。`kifu_closed` を dispatch する箇所は、`src/entities/file-tree/model/provider.tsx` の4つである。対局の記録先のファイルを破棄して、前の棋譜を開き直せなかった場合。開いている棋譜、またはその上位のフォルダを削除した場合。ワークスペースを変更して、開いている棋譜が新しいワークスペースの外になった場合。ファイルツリーを取得し直した結果に、開いている棋譜がない場合
- E3 は、ドックの見出しの盤の向きのボタン（`AnalysisControls`）と、操作 `board.togglePov` である。どちらも `useBoardOrientation` の `toggle` を呼び出す
- E4、E5、E9 は、ファイルツリーの状態と、`GameProvider` の `loadFailedAbsPath` だけが変わるイベントである。`useResetOrientationOnKifuChange` は、この値を読み取らない
- E6 では、開き直しを省略する判定が2つある（`FileNode` の `canSkipReopen` と、`selectNodeByAbsPath` の `canSkipOpen`）。省略しない場合は、同じパスで `game_loaded` を dispatch する。判定の内容は `docs/state-transitions/file-tree.md` に記載している
- E7 では、`GameFileTreeBridge` が `renameLoadedPath` を呼び出して、reducer が `path_renamed` で `loadedAbsPath` だけを変更する。`boardSeq` は変わらない
- E8 のパラメータは、`modal`、`dir`、`tab`、`dock`、`sfen`、`returnTo` である。`updateParams` は、URL が変わるたびに別の関数になり、エフェクトの依存配列に含まれるので、エフェクトは URL が変わるたびに実行する。E8 を、イベントの一覧から削除しない
- エフェクトの依存配列は `startPovFor` も含む。対局の記録先、または人が指す側が変わると、エフェクトを実行する。結果は E8 と同じである
- 条件が成立しなくなるイベントは E2 である（棋譜がなくなる）。値を変更しない再初期化は E6 である（同じパスの棋譜を表示し直す）。処理の途中の利用者の操作は、「遷移」の B3 に記載する。処理の失敗は E5 と E9 である

## 遷移

テストは、ファイルの名前を記載していない場合は、`src/features/board-orientation/model/__tests__/useBoardOrientation.test.tsx` にある。このテストは、`loadedAbsPath` と `boardSeq` を直接変更して、URL は `MemoryRouter` で検査する。

### B0（盤に棋譜がない）

- E1: `startPovFor` の戻り値が `undefined` の場合と `"keep"` の場合は B1 に、`"gote"` の場合は B2 に遷移する。`pov` が残っている B0 では、`undefined` の場合は `pov` を削除して B1 に、`"keep"` の場合は B2 に遷移する
  - テスト: 「消す `pov` が無ければ、棋譜が載っても履歴を触らない」「棋譜ごとの向きがあれば、その棋譜が載ったときにその向きにする」。`pov` が残っている B0 と、`"keep"` の場合は検査していない
- E2: 記録を更新する。`pov` を変更しない。B0 のままである。テストなし
- E3: 発生しない。盤の向きのボタンを含むドックは、盤に棋譜がある場合だけ表示する（`src/pages/AppLayout.tsx` の `KifuSwitch`）。操作 `board.togglePov` は、盤に棋譜がない場合は実行できない
- E6: `FileNode` は、開き直しを省略しない。盤に表示できた場合は E1 と同じ処理で、表示できない場合は E9 と同じである
  - テスト: `src/widgets/file-tree/ui/__tests__/FileNode.test.tsx` の「ツリーが開いたと言っていても、盤に載っていなければ開きに行く」
- E7: `GameFileTreeBridge` は、新しいパスで `loadGame` を呼び出す。棋譜の内容は同じなので、盤に表示できない（E9 と同じである）。状態を変更しない。テストなし

### B1（先手が手前）

- E1: `startPovFor` の戻り値が `undefined` の場合と `"keep"` の場合は、URL を更新しない。B1 のままである。`"gote"` の場合は B2 に遷移する
  - テスト: 「既定のまま別の棋譜が載っても、`pov` は付かず履歴も触らない」。`"gote"` の場合と `"keep"` の場合は検査していない
- E2: 記録を更新する。URL を更新しない。B0 に遷移する
  - テスト: 「既定のまま棋譜を閉じても、履歴を触らない」
- E3: `pov` を `gote` にする。履歴の項目を追加しないで、現在の項目を置き換える。B2 に遷移する
  - テスト: 「回すと後手側から見る」「回しても履歴を積まない」
- E6: 開き直しを省略した場合は、何も変更しない。省略しない場合は、記録を更新する。URL を更新しない。B1 のままである。テストなし
- E7: 記録を更新する。URL を更新しない。B1 のままである
  - テスト: 「既定のまま改名しても、`pov` は付かず履歴も触らない」

### B2（後手が手前）

- E1: `startPovFor` の戻り値が `undefined` の場合は、`pov` を削除して B1 に遷移する。`"gote"` の場合と `"keep"` の場合は、URL を更新しない。B2 のままである
  - テスト: 「別の棋譜が盤に載ったら向きを既定へ戻す」「棋譜ごとの向きがあれば、その棋譜が載ったときにその向きにする」「棋譜ごとの向きが keep なら、その棋譜が載っても向きを変えない」。`"gote"` の場合は検査していない
- E2: 記録を更新して、`pov` を削除する。B0 に遷移する
  - テスト: 「棋譜を閉じたら向きを既定へ戻す」「閉じたあとに別の棋譜が載れば、向きは既定へ戻る」
- E3: `pov` を削除する。B1 に遷移する
  - テスト: 「もう一度押すと先手側から見る」
- E6: 開き直しを省略した場合は、何も変更しない。省略しない場合は、記録を更新する。`pov` を削除しない。B2 のままである
  - テスト: 「同じ名前で載り直しても、向きを落とさない」「同じ名前で載り直したあとの改名でも、向きを落とさない」
- E7: 記録を更新する。`pov` を削除しない。B2 のままである
  - テスト: 「改名・移動では向きを落とさない」

### B0、B1、B2（記録が現在の値と同じ）

- E4、E5、E9: `loadedAbsPath` と `boardSeq` は変わらない。エフェクトを実行しない。状態を変更しない
  - テスト: 「盤に載っている棋譜が変わらない再描画では、向きは変わらない」。B2 で検査する
- E8: エフェクトを実行する。記録が現在の値と同じなので、何も変更しない。テストなし

### B3（記録が一致していない）

- E1、E2、E3、E4、E5、E6、E7、E8、E9: 発生しない。B3 のエフェクトは、次のレンダーより前に実行する。エフェクトは、記録を現在の値に更新して、B0、B1、B2 のどれかに遷移する。遷移先は、B3 になる前の状態の E1、E2、E6、E7 に記載している。`loadedAbsPath` または `boardSeq` が続けて変わった場合は、エフェクトを、レンダーごとに1回ずつ実行して、記録を1回ずつ更新する。エフェクトを実行する順序は React の動作であり、この文書の作成では、テストを実行して確認していない

## 不変条件

1. `pov` を変更するのは、盤に表示している棋譜が別の棋譜になった場合（E1 と E2）と、利用者が盤の向きを切り替えた場合（E3）だけである。「別の棋譜になった」とは、`loadedAbsPath` と `boardSeq` の両方が変わったことである。ファイルツリーの選択、URL の他のパラメータ、開いている棋譜のクリック、名前の変更と移動では変更しない。検査するテストは、「遷移」の B2 の E6 と E7 のテストと、「盤に載っている棋譜が変わらない再描画では、向きは変わらない」である。URL の他のパラメータの変更を検査するテストはない
2. `isGotePov` は `params.pov` だけで決定する。盤の向きを保持する別の変数を作成しない。作成すると、URL と盤の向きが一致しない状態になる。盤が `pov` を読み取ることは、`src/widgets/game-board/ui/__tests__/gameBoardOrientation.test.tsx` の「`?pov=gote` なら盤が回る」が検査する
3. 記録と、現在の `loadedAbsPath` と `boardSeq` の比較を削除しない。削除すると、URL の他のパラメータが変わるたびに、`pov` を削除する
4. `pov` を初期化する処理は、盤のコンポーネントの外で実行する。`BoardOrientationBridge` を `RuntimeProviders` がレンダーすることは、`src/app/providers/__tests__/runtimeProvidersBridges.test.tsx` の「盤の向きを落とす橋を載せる」が検査する。盤が `pov` を削除しないことは、`src/widgets/game-board/ui/__tests__/gameBoardOrientation.test.tsx` の「描き直しても、盤は自分から `pov` を落とさない」が検査する

## 設計の判断

- 初期化の判定には、盤に表示している棋譜（`loadedAbsPath`）と、盤の内容を入れ替えた回数（`boardSeq`）の組を使用する。ファイルツリーの `activeKifuPath` と `selectedNode` は使用しない。`openKifuNode` は、棋譜を構文解析できると `activeKifuPath` を変更するが、開始局面を盤に配置できない棋譜は `loadGame` が失敗して、盤は前の棋譜のままになる。`selectedNode` は、読み込みに失敗すると元に戻る。ファイルツリーの値を使用すると、盤の棋譜が変わっていない場合に、盤の向きを初期化する
- パスだけでは判定しない。名前の変更と移動でもパスは変わるが、盤の駒の配置は同じなので、盤の向きを維持する。`path_renamed` は `boardSeq` を変更しないので、`boardSeq` が同じ場合は、名前の変更または移動と判定する
- 同じパスの棋譜を表示し直した場合は、`boardSeq` は増えるが、盤の向きを維持する。この場合が発生するのは、盤に表示できない棋譜を開いた後に、前の棋譜をファイルツリーで選択し直した場合である。初期化すると、盤に表示できない棋譜を1回開くたびに、盤の向きが先手が手前に戻る
- 棋譜を閉じた場合に `reset_state` が `boardSeq` を増やすので、棋譜を閉じてから別の棋譜を表示した場合を、名前の変更と判定しない。検査するテストは「閉じたあとに別の棋譜が載れば、向きは既定へ戻る」である
- `pov` を初期化する処理は、盤のコンポーネントの外（`BoardOrientationBridge`）に配置する。盤は、棋譜がある場合だけレンダーする。盤の中に配置すると、棋譜を閉じた時点で、初期化する処理も一緒にアンマウントして、`pov` が URL に残る
- `pov` が、設定する値と同じ場合は、`updateParams` を呼び出さない。`updateParams` は、URL が同じ場合も `navigate` を呼び出すので、URL を読み取るコンポーネントをレンダーし直すためである。検査するテストは「消す `pov` が無ければ、棋譜が載っても履歴を触らない」である
- E4、E5、E9 は、1つのテストで検査する。`useResetOrientationOnKifuChange` は、ファイルツリーの状態を読み取らないので、3つとも、`loadedAbsPath` が変わらないレンダーになる。ファイルツリーの状態を読み取る実装に変更する場合は、3つのテストを分ける

## 次に実施する作業

### テストを作成する

テストは `src/features/board-orientation/model/__tests__/useBoardOrientation.test.tsx` に作成する。

- B0×E8、B1×E8、B2×E8: 「B2×E8: pov の他のパラメータが変わっても、pov を削除しない」。不変条件1と不変条件3を検査する。B0 と B1 は、同じ分岐を実行する
- B0×E2、B0×E7: 「B0×E2: 盤に棋譜がない間に棋譜を閉じても、残っている pov を変更しない」。B0×E7 は、`loadedAbsPath` と `boardSeq` が変わらないので、E4、E5、E9 のテストと同じ分岐を実行する
- B1×E6: 「B1×E6: 先手が手前のまま同じ棋譜を表示し直しても、履歴を変更しない」

### 画面で動作確認する

- B0 で `pov` が残る経路: 後手が手前の状態で、設定の画面からワークスペースを変更する。再読み込みの後に、URL に `pov=gote` が残ることと、次に開いた棋譜が、先手が手前で表示されることを確認する
