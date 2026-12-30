# 状態遷移表: アプリの全体

対象は、設定の読み込みの状態で画面を決定するコード（`src/pages/BootRoute.tsx` の `BootRoute`、`src/app/routing/guards/RequireRootDir.tsx` の `RequireRootDir`）と、作業画面の provider を配置するコード（`src/app/routing/RuntimeShell.tsx`、`src/app/providers/RuntimeProviders.tsx`）である。この表に固有の state はない。状態は、4つの provider の値の組み合わせである。`AppConfigProvider` の `config`、`isLoading`、`error`、ファイルツリーの `activeKifuPath`、`EngineProvider` の `isReady`、`AnalysisProvider` の `isAnalyzing` を使用する。

この表は、アプリの全体の状態の遷移先を記載する。1つのスライスだけが処理する組み合わせは、遷移先と、そのスライスの表のパスを記載して、遷移の内容とテストは記載しない。設定の失敗（E2）と、ワークスペースの変更（E3、E11）は、複数のスライスに影響するので、この表に内容とテストを記載する。

確認する動作: 設定の読み込みまたは書き込みが失敗した場合と、ワークスペースを変更した場合に、作業画面の provider が、前のワークスペースの値を使用して動作を続けないか。

## 要約

- 組み合わせは77個である。「テストなし」のセルは4個である（A2×E11、A3×E11、A4×E11、A5×E11）。ワークスペースのフォルダの名前を変更した場合に、ファイルツリー、開いている棋譜、索引の3つを組み合わせて検査するテストがない
- 「仕様なし」のセルはない
- 次に実施する作業は、作成するテストが1件、画面で動作確認する事項が2件である

## 状態

| ID  | 名前                     | 条件式                                  | 値を設定する箇所    |
| --- | ------------------------ | --------------------------------------- | ------------------- |
| A0  | 設定を読み込んでいる     | `config` が `null` で、`isLoading` が真 | `AppConfigProvider` |
| A1  | ワークスペースがない     | `error` がなく、`root_dir` がない       | `AppConfigProvider` |
| A2  | 棋譜を開いていない       | `activeKifuPath` が `null`              | ファイルツリー      |
| A3  | エンジンを使用できない   | 棋譜を開いていて、`isReady` が偽        | `EngineProvider`    |
| A4  | エンジンを使用できる     | `isReady` が真で、`isAnalyzing` が偽    | `EngineProvider`    |
| A5  | 検討中                   | `isReady` と `isAnalyzing` が真         | `AnalysisProvider`  |
| A6  | 設定の失敗を表示している | `error` が `null` ではない              | `AppConfigProvider` |

- A2 から A5 は、`error` が `null` で、`config.root_dir` がある状態である。A3 から A5 は、棋譜を開いている（`activeKifuPath` が `null` ではない）状態である
- A0 では、`/` と `/app` のどちらも `BootSplash` を表示する。`RequireRootDir` は `isLoading && !config` で判定する。設定を読み込み直している間（`config` があり、`isLoading` が真）は、A0 ではない。`/app` は作業画面のレンダーを続けて、`/` は `BootSplash` を表示する
- A1 では、`/` がワークスペースの選択（`StartScreen`）を表示する。`/app` を開くと `/` に移動する
- A2 から A5 では、`/app` が作業画面を表示する。`/` を開くと `/app` に移動する
- A6 では、`/` が `StartScreen` に失敗の文を表示する。`config.root_dir` がある場合も、`/app` に移動しない。`/app` を開くと `/` に移動する。作業画面の provider（`RuntimeProviders`）はマウントしていない
- A3 は、エンジンを起動している状態と、起動に失敗した状態を区別しない。区別は `docs/state-transitions/engine.md` に記載している。`isReady` は、`EngineProvider` の `phase` が `"ready"` で、エンジンの情報があり、起動した設定（`activeRuntime`）が、選択しているプリセットの設定（`desiredRuntime`）と同じ場合に真である。プリセットを変更して、前の設定のプロセスが動作している間は、偽である
- A3 には、`isAnalyzing` が真で、`isReady` が偽の状態を含める。検討を開始する指示を保持して、エンジンの起動を待っている状態である（`docs/state-transitions/engine-standardization.md`）
- A2 は、エンジンを使用できるかどうかを区別しない。エンジンは、棋譜を開いていなくても起動する
- 対局の状態は、この表の状態に含めない。`docs/state-transitions/game-session.md` に記載している
- 画面に表示する文と、表示する条件は `docs/spec/screens/boot.md` の「表示する条件」と「エラーの表示」に記載している

## イベント

| ID  | 名前                                     | 発生元                 |
| --- | ---------------------------------------- | ---------------------- |
| E1  | 設定の読み込みが完了する                 | `AppConfigProvider`    |
| E2  | 設定の読み込みまたは書き込みが失敗する   | `AppConfigProvider`    |
| E3  | ワークスペースを選択する                 | 起動の画面、設定の画面 |
| E4  | 棋譜を開く                               | ファイルツリー         |
| E5  | 棋譜を閉じる                             | ファイルツリー         |
| E6  | プリセットを選択する                     | 設定の画面             |
| E7  | エンジンを使用できる状態になる           | `EngineProvider`       |
| E8  | エンジンを使用できない状態になる         | `EngineProvider`       |
| E9  | 検討を開始する、または中断する           | 利用者の操作           |
| E10 | ファイルの操作が失敗する                 | ファイルツリー         |
| E11 | ワークスペースのフォルダの名前を変更する | ファイルツリー         |

- E1 は、起動した時点の読み込み（`loadConfig`）の成功である。設定を読み込み直す処理の成功は、E1 に含めない
- E2 は、`AppConfigProvider` の `error` を設定する失敗である。該当する処理は、起動した時点の読み込み、`chooseRootDir`（E3）、`setLastPresetId`（E6）の3つである。他の設定の書き込み（`setRootDir`、`chooseEngineRoot`、`setDisplayConfig`、`setMateSearchConfig`、`setGameStartConfig`、`setSaveDirConfig`）の失敗は、`error` を設定しないで、呼び出した側に失敗を返す。E2 に含めない
- E3 は、フォルダを選択するダイアログで、フォルダを選択することである。A1 と A6 では、「フォルダを選択…」のボタン（`ChooseWorkspaceButton`）で実行する。A2 から A5 では、設定の画面の「ワークスペース」タブの「保存場所」で実行する（`docs/spec/screens/settings.md`）。ダイアログを取り消した場合は、E3 は発生しない
- E5 には、利用者の操作がない。ファイルツリーが `kifu_closed` を dispatch する場合は4つである。対局の記録先のファイルを破棄して、前に開いていた棋譜を開き直せない場合、開いている棋譜またはその上位のフォルダを削除した場合、`root_dir` が変わって、開いている棋譜が新しいワークスペースの外になった場合、ファイルツリーを読み込み直して、開いている棋譜がファイルツリーにない場合である
- E9 の操作は、ドックの検討のビューのボタンと、割り当てを変更できる操作（`analysis.toggle`）である
- E11 は、ファイルツリーで、ワークスペースのフォルダの名前を変更して、ディスクの名前の変更と、設定の書き込み（`setRootDir`）が成功することである。`config.root_dir` が、ウィンドウを読み込み直さないで変わる。設定の書き込みが失敗した場合は、E10 である
- 条件が成立しなくなるイベントは、E2（作業画面を表示する条件）、E5（棋譜を開いている条件）、E8（エンジンを使用できる条件）である。値を変更しない再初期化は、E3 の後のウィンドウの読み込み直しと、設定の読み込み直しである。処理の途中での利用者の操作は、A0 では発生しない。`BootSplash` には操作がない。処理の失敗は、E2 と E10 である

## 遷移

テストは、ファイルの名前を記載していない場合は、`src/app/routing/__tests__/startupRoutes.test.tsx` にある。「設定のテスト」は `src/entities/app-config/model/__tests__/provider.test.tsx` である。

### A0（設定を読み込んでいる）

- E1: `root_dir` がない場合は、A1 に遷移する。ある場合は、`/` から `/app` に、履歴を追加しないで移動して、A2 に遷移する
  - テスト: 「設定を読んでいる間は起動画面を出す」「ルートが無ければフォルダを選ばせる」「ルートがあれば、履歴を積まずにファイルツリーへ着く」「初めて読んでいる間は起動画面を出し、中身を描かない」
- E2: `error` に失敗の文を設定する。`config` は `null` のままである。A6 に遷移する
  - テスト: 設定のテストの「起動時に読めなければ error に積み、config は null のまま」、「設定が読めていなければ最初の画面へ戻す」
- E3、E4、E5、E6、E7、E8、E9、E10、E11: 発生しない。`BootSplash` だけを表示していて、作業画面の provider をマウントしていない

### A1、A6（起動の画面を表示している状態）

- E1: 発生しない
- E4、E5、E6、E7、E8、E9、E10、E11: 発生しない。作業画面の provider をマウントしていない

### A1（ワークスペースがない）

- E2: `chooseRootDir` が失敗した場合に発生する。`error` に失敗の文を設定して、A6 に遷移する
  - テスト: 設定のテストの「ワークスペースを選べなければ error に積み、null を返す」
- E3: 設定を読み込み直す。読み込み直している間は、`/` は `BootSplash` を表示する。完了すると、`/app` に、履歴を追加しないで移動して、A2 に遷移する
  - テスト: 「フォルダを選べたら、履歴を積まずに作業画面へ移る」「選ばずに閉じたら動かない」、設定のテストの「ワークスペースを選べたら読み直して、選んだ先を返す」

### A6（設定の失敗を表示している）

- E2: `chooseRootDir` が失敗した場合に発生する。`error` を、新しい失敗の文に置き換える。A6 のままである
  - テスト: 設定のテストの「ワークスペースを選べなければ error に積み、null を返す」。A6 から開始する場合は検査していない
- E3: 設定を読み込み直す処理が、`error` を `null` にする。完了すると、`/app` に移動して、A2 に遷移する。ダイアログを取り消した場合は、`error` を変更しない
  - テスト: 「設定が読めなかった画面でも、選べたら作業画面へ移る」、設定のテストの「選び直しを取り消しても、元の失敗の理由を消さない」、`src/app/routing/__tests__/startupErrorRoute.test.tsx` の「行き止まりにしない。選び直す手段を出す」

### A2、A3、A4、A5（作業画面を表示している状態）

- E1: 発生しない
- E2: `chooseRootDir`（E3）または `setLastPresetId`（E6）が失敗した場合に発生する。`RequireRootDir` が `/` に、履歴を追加しないで移動させる。`RuntimeProviders` をアンマウントして、A6 に遷移する。`config.root_dir` は残るが、`/` は `/app` に移動しない。アンマウントで各 provider が実行する処理は、スライスの表に記載している。検討中（A5）のセッションの解放は `docs/state-transitions/analysis.md` に記載している
  - テスト: 「ルートがあっても、失敗が立っていれば最初の画面へ戻す」、`src/app/routing/__tests__/startupErrorRoute.test.tsx` の「設定の更新が落ちたあとでも、/ と /app を往復しない」、設定のテストの「使うプリセットを書けなければ error に積む」「使うプリセットの保存は、ファイルを読めなければ書かずに error に積む」。アンマウントの後の、エンジンのプロセスと対局の状態は検査していない
- E3: `chooseRootDir` が成功した後に、`window.location.reload()` でウィンドウを読み込み直して、A0 に遷移する。フロントエンドの state は全部破棄する。`root_dir` を使用する provider が多いので、provider ごとに値を変更しないで、全部を作成し直す
  - テスト: `src/features/settings/ui/tabs/__tests__/WorkspaceTab.test.tsx` の「選んだらアプリを読み直す」「選ばなければ読み直さない」。読み込み直した後の、Rust の側の状態（エンジンのプロセス、検討のセッション、対局）は検査していない
- E10: アプリの全体の状態を変更しない。失敗の表示は `docs/state-transitions/file-tree.md` と `docs/state-transitions/failure-surfacing.md` に記載している
- E11: `config.root_dir` が新しいパスに変わる。`FileTreeRootGate` と `SearchRootGate` が、新しいパスを provider に渡す。ファイルツリーは新しいパスで読み込み直して、索引は開き直す。開いている棋譜のパスは、新しいパスに置き換える。アプリの全体の状態を変更しない。スライスごとの内容とテストは `docs/state-transitions/file-tree.md` と `docs/state-transitions/search.md` に記載している。ファイルツリー、開いている棋譜、索引の3つを組み合わせて検査するテストはない。テストなし

### A2（棋譜を開いていない）

- E4: ファイルツリーが棋譜を読み込んで、盤に表示する。`isReady` が偽の場合は A3 に、真の場合は A4 に遷移する。遷移の内容は `docs/state-transitions/file-tree.md` と `docs/state-transitions/game.md` に記載している
- E5: 発生しない
- E6: 選択したプリセットを設定に保存して（`setLastPresetId`）、`EngineRuntimeGate` が、プリセットの設定を `EngineProvider` に渡す。A2 のままである。保存の失敗は E2 である。遷移の内容は `docs/state-transitions/engine.md` に記載している
- E7、E8: A2 のままである。遷移の内容は `docs/state-transitions/engine.md` に記載している
- E9: 盤に表示している局面がないので、検討の操作を実行できない（`useAnalysisToggle` の `canRun`）。状態を変更しない。遷移の内容は `docs/state-transitions/engine-standardization.md` に記載している

### A3（エンジンを使用できない）

- E4: 別の棋譜を読み込む。A3 のままである。遷移の内容は `docs/state-transitions/game.md` に記載している
- E5: A2 に遷移する。遷移の内容は `docs/state-transitions/file-tree.md` に記載している
- E6: A2 の E6 と同じ処理を実行する。A3 のままである
- E7: `isAnalyzing` が偽の場合は A4 に遷移する。検討を開始する指示を保持している場合は、検討を開始して、A5 に遷移する。遷移の内容は `docs/state-transitions/engine-standardization.md` に記載している
- E8: A3 のままである。遷移の内容は `docs/state-transitions/engine.md` に記載している
- E9: エンジンを使用できない間に検討を開始すると、検討を開始する指示を保持する。`isAnalyzing` は真になるが、A3 のままである。遷移の内容は `docs/state-transitions/engine-standardization.md` に記載している

### A4（エンジンを使用できる）

- E4: 別の棋譜を読み込む。A4 のままである。遷移の内容は `docs/state-transitions/game.md` に記載している
- E5: A2 に遷移する。遷移の内容は `docs/state-transitions/file-tree.md` に記載している
- E6: 選択したプリセットの設定で、エンジンを起動し直す。A3 に遷移して、起動が完了すると E7 が発生する。遷移の内容は `docs/state-transitions/engine.md` に記載している
- E7: 発生しない
- E8: A3 に遷移する。遷移の内容は `docs/state-transitions/engine.md` に記載している
- E9: 検討を開始して、A5 に遷移する。遷移の内容は `docs/state-transitions/analysis.md` に記載している

### A5（検討中）

- E4: 別の棋譜を読み込んで、新しい局面で検討を続ける。A5 のままである。遷移の内容は `docs/state-transitions/analysis.md` に記載している
- E5: 盤に表示している局面がなくなるので、検討を中断する。A2 に遷移する。遷移の内容は `docs/state-transitions/engine-standardization.md` に記載している
- E6: 選択したプリセットの設定で、エンジンを起動し直す。A3 に遷移する。遷移の内容は `docs/state-transitions/engine-standardization.md` に記載している
- E7: 発生しない
- E8: A3 に遷移する。Rust の検討のセッションが残るかどうかは `docs/state-transitions/analysis.md` に記載している。フロントエンドの検討の状態と、Rust のセッションが一致しなくなると、検討を開始も停止もできない状態になる
- E9: 検討を中断して、A4 に遷移する。遷移の内容は `docs/state-transitions/analysis.md` に記載している

## 不変条件

1. A2 から A5 では、`config.root_dir` は `null` ではない。`RequireRootDir` が、`root_dir` がない場合に `/` に移動させる。この条件が成立しない場合は、`FileTreeProvider` が、`rootDir` が `null` の状態で動作する。テストは「ルートが無ければ、履歴を積まずに最初の画面へ戻す」である
2. A4 と A5 では、選択しているプリセットの設定で起動したエンジンを使用できる。`isReady` は、`phase` が `"ready"` であることに加えて、`desiredRuntime` と `activeRuntime` が同じであることを判定する。プリセットを変更して、前の設定のプロセスが動作している状態を、A4 として扱わない
3. A6 では、作業画面の provider は動作していない。`error` がある間は、`config.root_dir` があっても、`RequireRootDir` が `RuntimeProviders` をレンダーしない
4. A6 から、ワークスペースを選択して、作業画面に戻ることができる。`/` と `/app` の間で、移動を繰り返さない。テストは `src/app/routing/__tests__/startupErrorRoute.test.tsx` の「設定の更新が落ちたあとでも、/ と /app を往復しない」「行き止まりにしない。選び直す手段を出す」である

## 設計の判断

- `error` を設定する処理は、起動した時点の読み込み、`chooseRootDir`、`setLastPresetId` の3つだけにする。`setRootDir` と `chooseEngineRoot` は、失敗しても `error` を設定しない。`error` を設定すると、呼び出した側が失敗を画面に表示する前に、`RequireRootDir` が `RuntimeProviders` の全体をアンマウントするためである。この2つは、`settled` を dispatch して `isLoading` を偽にして、失敗を呼び出した側に返す。テストは、設定のテストの「設定の更新の失敗を error に積まない」「エンジンのフォルダを選べなければ Err で返し、error に積まず、isLoading を降ろす」である
- `error` がある間は、`config.root_dir` があっても、`/` に移動させる。`/` の画面は、`error` がある間は `/app` に移動させない。理由は `docs/spec/screens/boot.md` の「設計の判断」に記載している
- 設定を読み込み直している間は、`RequireRootDir` は、前の設定で作業画面のレンダーを続ける。`BootSplash` に切り替えると、`RuntimeProviders` をアンマウントして、作業画面の state を破棄するためである。テストは「読み直している間は、前の設定のまま中身を描き続ける」である
- 設定の画面でワークスペースを変更した場合は、ウィンドウを読み込み直す。`root_dir` を使用する provider が多いので、provider ごとに値を変更する方法を採用しなかった
- この表は、スライスの表の内容を複製しない。同じ遷移を2つの表に記載すると、一方だけが変更される可能性があるためである

## 次に実施する作業

### テストを作成する

- 「A3×E11: ワークスペースのフォルダの名前を変更すると、ファイルツリー、開いている棋譜、索引が、新しいパスを使用する」。`RuntimeProviders` の一部（`FileTreeRootGate`、`GameMoveGate`、`SearchRootGate`）を組み合わせてレンダーする。A2、A4、A5 の E11 は、このテストと、スライスごとのテストで検査する

### 画面で動作確認する

- 検討中（A5）に、設定の画面でワークスペースを変更する。ウィンドウを読み込み直した後に、前の検討のセッションが Rust に残っていないこと、検討を開始できること
- 検討中（A5）に、選択するプリセットの保存を失敗させる（E2）。起動の画面に移動した後に、ワークスペースを選択し直して、検討を開始できること
