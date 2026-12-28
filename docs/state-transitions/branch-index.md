# 決定表: 分岐の候補の位置の値

対象は、`src/entities/kifu/model/branch.ts` の `BranchIndex`（`number` に brand を付けた型）と変換の関数、`src/entities/kifu/lib/branchEdit.ts` の編集の関数である。`BranchIndex` は、1つの手数の、分岐の候補の一覧の中の位置である。本譜は `MAIN_LINE`（0）で、k 番目の変化は `k + 1` である。棋譜のデータの `forks` の添字（`forkIndex`）は、本譜に値がなく、k 番目の変化が `k` である。2つの値は1異なる。

確認する動作: 範囲の外の値と、整数ではない値を、別の候補を指す値として処理して、利用者が指定していない変化を、入れ替えまたは削除しないか。

## 要約

- 値の分類は5個である。値を作成する規則は5個、値を使用する規則は5個である
- テストがない組み合わせは2個である。`-0` を、値を使用する関数に渡す場合。`branchIndexAfterRemoval` に `MAIN_LINE` を渡した結果を、`setBranchIndex` に渡す場合。2個目は、現在のコードでは実行されない
- `as BranchIndex` で作成した値は、型でもテストでも検査していない。`as BranchIndex` を記載しているのは、`branch.ts` の4か所だけである
- 次に実施する作業は、作成するテストが2件である

## 条件

| ID  | 条件（値の分類）                | 判定する箇所        |
| --- | ------------------------------- | ------------------- |
| S0  | 整数の0（`-0` を含む）          | `assertBranchIndex` |
| S1  | 1以上で、候補の数より小さい整数 | `assertBranchIndex` |
| S2  | 候補の数以上の整数              | `assertBranchIndex` |
| S3  | 負の整数                        | `assertBranchIndex` |
| S4  | 整数ではない値                  | `assertBranchIndex` |

- S4 は、小数、`NaN`、無限大である
- 候補の数は、`forks` の要素の数に1を加えた値と、一致しない場合がある。`readCandidates` が、同じ手数の、変化の中の変化を、同じ階層の候補に展開するためである（`src/entities/kifu/lib/__tests__/branchEdit.test.ts` の「持ち上げて平坦にしてから書き戻す」）

## 規則

### 値を作成する関数

テストは、全部 `src/entities/kifu/model/__tests__/branch.test.ts` にある。鉤括弧の1つ目は `describe` の名前である。

- N1: `MAIN_LINE` は S0 である。定数なので、値だけを検査するテストはない。テストなし
- N2: `branchIndexFromSelection` は、`null` と `undefined` を `MAIN_LINE` に変換する。その他の値は N3 で変換する
  - テスト: 「branchIndexFromSelection」の「本譜の選択は MAIN_LINE」「変化の添字は1ずれる」「負の添字は throw する」「整数でない添字は throw する」
- N3: `branchIndexFromForkIndex` は、0以上の整数に1を加えた値を返す。負の値と、整数ではない値には、例外を発生させる。負の値を拒否する理由は、`-1` を `MAIN_LINE` に変換して、範囲の外の値を本譜として処理することを防止するためである。候補の数は受け取らないので、結果は S1 または S2 である
  - テスト: 「branchIndexFromForkIndex」の「forks の添字は1ずれた位置になる」「0以上の整数でなければ throw する」
- N4: `neighborBranchIndex` は、一覧の1つ上、または1つ下の位置を返す。範囲を検査しない。一覧の先頭で上を指定すると `-1`（S3）を、末尾で下を指定すると候補の数以上の値（S2）を返す
  - テスト: 「neighborBranchIndex」の「一覧で1つ上/下に並ぶ位置」「一覧の端では範囲外の値を返す（検査しない）」
- N5: `branchIndexAfterRemoval` は、1を引いた値を返す。範囲を検査しない。`MAIN_LINE` を渡すと `-1`（S3）を返す
  - テスト: 「branchIndexAfterRemoval」の「自分より前が1つ消えた位置」「MAIN_LINE に対しては MAIN_LINE 未満を返し、変換側が throw する」

N4 と N5 は、候補の数を受け取らないので、範囲の外の値を返す場合がある。値が有効かどうかは、値を使用する関数が判定する。

### 値を使用する関数

- U1: `assertBranchIndex` は、S4 に「is not an integer」の例外を、S2 と S3 に「is out of range」の例外を発生させる。整数であることを、範囲より先に検査する。S0 と S1 は通過する。`swapBranchesInKifu`、`deleteBranchInKifu`、`countMovesToDelete` が、候補を読み取った直後に呼び出す
  - テスト: `src/entities/kifu/lib/__tests__/branchEdit.test.ts` の「MAIN_LINE より小さい添字は throw する」「一覧の末尾で「下へ」を押した値は throw する」「候補数を超える添字は throw する」「整数でない対象は throw する」「範囲外の対象は throw する」「範囲外の target は範囲の検査で落ちる（削除と同じ条件）」「整数でない target も落ちる」
- U2: `forkIndexFromBranchIndex` は、S0、S3、S4 に例外を発生させる。S1 と S2 には、1を引いた値を返す。候補の数は受け取らないので、上限を検査しない。上限を検査するのは U1 だけである
  - テスト: `src/entities/kifu/model/__tests__/branch.test.ts` の「forkIndexFromBranchIndex」の「本譜は forks の外にいるので throw する」「変化は1ずれた添字になる」「整数でない値も throw する（作る側と同じ値域を弾く）」
- U3: `forkIndexOrNull` は、`MAIN_LINE` に `null` を返す。その他の値は U2 で変換する
  - テスト: `branch.test.ts` の「forkIndexOrNull」の「本譜は null」「変化は0始まりの forkIndex に戻る」「branchIndexFromSelection と往復しても値が変わらない」
- U4: `setBranchIndex`（`branchEdit.ts` の中だけで使用する関数）は、`MAIN_LINE` の場合は、その手数の変化の選択を解除する。その他の値は U2 で変換して、選択に設定する。S3 と S4 には、U2 の例外が発生する
  - テスト: `branchEdit.test.ts` の「消えた候補より後ろにいたら、同じ変化を指し続けるよう番号が詰まる」
- U5: `branchLabel` は、`forks` の添字を受け取り、表示する名前を返す。値がない場合は「本譜」を、その他の値は「変化」と、1を加えた番号を返す。例外を発生させない。無効な値には、無効な番号の名前（例: 「変化0」「変化NaN」）を返す
  - テスト: `branch.test.ts` の「branchLabel」の「番号は forkIndex から作り、BranchIndex と一致する」「壊れた forkIndex でも throw しない」

## 不変条件

1. `forks` の添字として書き込む値（`ForkPointer` の `forkIndex`）は、0以上の整数である。負の値または小数を書き込むと、書き込んだ箇所では例外が発生しないで、後の処理で例外が発生する。`src/entities/kifu/lib/resolveLine.ts` の `resolveLine` は、「resolveLine failed」の例外を発生させる。`src/entities/kifu/lib/kifuPlayer.ts` の `forkAndForward` は、`forks` の要素の数以上の値では `false` を返すが、負の値と、整数ではない値は検査しないので、その後の `resolveLine` で例外が発生する
2. 無効な `forkIndex` を破棄する処理は、`src/entities/kifu/lib/advanceWithPlan.ts` の `advanceWithPlan` だけである。`advanceWithPlan` は、無効な値を破棄して、現在の手順を1手進める。`KifuPlayer` の `goto` に渡す処理と、`descendTo` は、値を検査しない。`state.cursor` の `forkPointers` には、無効な値は入らない。`state.cursor` を作成するのは `cursorFromPlayer` だけで、値は `KifuPlayer` が変化を選択できた結果であるためである
3. 要求した局面に到達したかどうかは、`tesuu` では判定できない。`goto` は、存在しない変化の指定を、エラーを返さないで無視して、同じ `tesuu` の別の手順に到達する。判定には `src/entities/kifu/lib/playerCursor.ts` の `reachedCursor` を使用する。局面検索のヒットを開く処理は `reachedCursor` を使用していない（`docs/spec/screens/position-search.md` の「実装していない動作」）
4. 範囲の外の値を、エラーを報告しないで、別の候補を指す値に変換しない。配列の `splice` は、`NaN` と小数を0の方向の整数に変換するので、大小の比較だけで検査すると、`NaN` を本譜の削除として処理する。そのため、整数であることを先に検査する（U1）
5. 表示のための関数（U5）は、例外を発生させない。`branchLabel` は、棋譜の一覧と、分岐のメニューが、レンダーの途中で呼び出す。値の検査は、編集の関数（`swapBranchesInKifu` と `deleteBranchInKifu`）が実行する

## 設計の判断

- 値の分類を、先に全部列挙する。分類を列挙しないで検査を1つずつ追加すると、空の配列、`[null]`、`NaN` と小数、負の値の順に、1つの分類ずつ検査の不足が見つかるためである
- `forkIndex` と `BranchIndex` を、別の型にする。2つを取り違えると、利用者が指定した変化と異なる変化を削除して、棋譜のファイルに保存する
- `BranchIndex` を作成してよいのは、`branch.ts` の変換の関数（N1 から N5）だけである。brand を付けた型は、`number` からの代入を型エラーにするが、`as BranchIndex` は型エラーにしない

## 次に実施する作業

### テストを作成する

- `-0`: `src/entities/kifu/lib/__tests__/branchEdit.test.ts` に、「-0 は MAIN_LINE と同じ候補として処理する」を作成する。`Number.isInteger(-0)` は真なので、S0 と同じ分岐を実行する。この動作は、この文書の作成では実行して確認していない
- `as BranchIndex`: `src/` のファイルのうち、`branch.ts` の他のファイルが `as BranchIndex` を記載していないことを検査するテストを作成する。現在は、検査する lint の規則とテストがない

`branchIndexAfterRemoval` に `MAIN_LINE` を渡した結果を `setBranchIndex` に渡す組み合わせのテストは、作成しない。`branchIndexAfterRemoval` を呼び出す `reindexForkPointersAfterDelete` は、選択している候補が `MAIN_LINE` の場合は、呼び出す前に返るためである。
