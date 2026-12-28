# 状態遷移表: 検討のエンジンの状態の語

対象は `src/entities/analysis/lib/engineStatus.ts` の `engineStatusOf` である。`engineStatusOf` は、ドックの見出しに表示する状態の語を、3つの値から計算する。エンジンの起動の状態（`src/entities/engine/model/reducer.ts` の `phase`）、エンジンを使用できない理由（`src/entities/engine/lib/notReadyReason.ts` の `notReadyReasonOf`）、検討の状態（`src/entities/analysis/model/reducer.ts` の `analysisReducer`）である。状態の型は `EngineStatus` である。Rust の側の処理は `src-tauri/src/engine/analysis/coordinator.rs` と `src-tauri/src/engine/analysis/analyzer.rs` にある。

次の内容は、この表に記載しない。検討のセッションと、遅れて届いた検討の結果は `docs/state-transitions/analysis.md` に記載する。エンジンの起動と終了の処理は `docs/state-transitions/engine.md` に、使用していないプロセスの待機は `docs/state-transitions/engine-pool.md` に、詰み探索は `docs/state-transitions/mate-search.md` に記載する。状態ごとの語、ボタン、通知の文は `docs/spec/features/engine-standardization.md` の「エンジンの状態」に記載している。対局（`start_game`）のエンジンは対象外である。終了条件（時間、深さ、ノード数）による遷移は実装していない（`docs/spec/features/engine-standardization.md` の「実装していない動作」）。

確認する動作: エンジンの起動、終了、応答しない状態と、利用者の検討の操作がどの順序で発生しても、状態の語がエンジンの実際の状態と一致して、探索中のエンジンに次の局面を送らないか。

## 要約

- 組み合わせは162個である。「テストなし」のセルは12個である。影響が最も大きいセルは V4×E9 と V4×E14 である。中断の完了を待っている間に、探索が完了した場合と、盤の局面がなくなった場合の動作を、テストが検出しない
- 「仕様なし」のセルは1個である（V0×E13 の、検討の開始の拒否の通知が残っている場合）
- フロントエンドのテストは、Tauri コマンドとイベントをテスト用の関数に置き換えている。Rust のテストは、テスト用のエンジンを使用していて、Unix だけで実行する。フロントエンドと Rust の両方を実行するテストと、実際のエンジンを使用するテストはない
- 次に実施する作業は、作成するテストが9件、決定する事項が2件、画面で動作確認する事項が3件である

## 状態

| ID  | 名前                         | 条件式                         | 値を設定する箇所      |
| --- | ---------------------------- | ------------------------------ | --------------------- |
| V0  | エンジンなし                 | `no-engine`                    | `notReadyReasonOf`    |
| V1  | 起動中                       | `starting`                     | `notReadyReasonOf`    |
| V2  | 待機中                       | `standing-by`                  | `stop_analysis`       |
| V3  | 検討中                       | `analyzing` で `stopping` が偽 | `begin_start`         |
| V4  | 検討中（中断の完了を待つ）   | `analyzing` で `stopping` が真 | `begin_stop`          |
| V5  | 検討完了                     | `finished`                     | `finish_analysis`     |
| V6  | 応答なし                     | `unresponsive`                 | `engine_unresponsive` |
| V7  | エンジン終了                 | `exited`                       | `engine_exited`       |
| V8  | 起動失敗、起動を中止しました | `failed`、`cancelled`          | `initialize_error`    |

- 条件式は `EngineStatus` の値である。V1 の画面の語は「起動中…」である。V4 に対応する `EngineStatus` の値はない。V4 の画面の語は V3 と同じ「検討中」で、異なるのは「検討を中断」のボタンが無効であることだけである
- `engineStatusOf` は、次の順序で判定する。エンジンの状態を、検討の状態より先に判定する
  1. `notReadyReason` が `no-engine` の場合は V0
  2. `phase` が `exited` の場合は V7
  3. `phase` が `unresponsive` の場合は V6
  4. `phase` が `error` の場合は V8。失敗の種類が `cancelled` の場合は「起動を中止しました」、他の場合は「起動失敗」である
  5. `notReadyReason` が `starting` の場合は V1
  6. `notReadyReason` が `failed` の場合は V8（「起動失敗」）
  7. `isAnalyzing` と `starting` の両方が偽の場合は V2
  8. `finished` が真で、`analyzedSfen` が盤の局面と同じ場合は V5
  9. 他の場合は V3。`stopping` が真の場合は V4
- 検討を開始する指示は `isAnalyzing` である。「検討を開始」で設定する。解除する場合は `docs/spec/features/engine-standardization.md` の「検討の開始と中断」に記載している。指示はアプリに1つで、棋譜ごとには保持しない。ファイルに保存しない
- V0 になるのは、プリセットを選択していない場合だけである（`desiredRuntime` が `null` で、`presetIncomplete` が偽）
- V1 には3つの場合がある。`phase` が `initializing` の場合。`phase` が `idle` で、起動を開始する前の場合。`phase` が `ready` で、起動済みの設定が、選択したプリセットの設定と異なる場合（起動し直す前の、エンジンの終了を待っている間）である
- V3 には2つの場合がある。セッションを保持していて、エンジンが探索している場合と、Rust に送った開始の結果を待っている場合である。「検討を開始」を押した時点で `starting` が真になるので、状態の語は、Rust がセッションを返す前に「検討中」になる
- V8 には2つの場合がある。起動が失敗した場合（`phase` が `error`）と、選択したプリセットにエンジンのパスがない場合（`presetIncomplete` が真。`phase` は `idle`）である
- V6 の理由（`unresponsiveReason`）は2つである。`noAnswer` は、エンジンが `stop` に `bestmove` を返さない場合である。`unwritable` は、エンジンに書き込めない場合である。通知の見出しが異なる
- エンジンのプロセスの状態を、次の6つの記号で記載する。対応する型はない。`docs/state-transitions/engine.md` の P0 から P3 は、同じ記号で別の内容（Rust の起動の処理の状態）である
  - P0: 検討が使用するプロセスがない。検討から外したプロセスは、プールに待機している場合がある（`docs/state-transitions/engine-pool.md`）。V0、V7、V8 が該当する
  - P1: `usi` と `isready` の応答を待っている。V1 が該当する
  - P2: `readyok` を返した後で、探索していない。V2 と V5 が該当する
  - P3: `go` を受け取って、`bestmove` を返していない。V3 が該当する
  - P4: `stop` を受け取って、`bestmove` を返していない。V4 が該当する。V3 で局面を移動した直後と、V3 で盤の局面がなくなった直後も該当する
  - P5: `stop` を受け取ってから3秒（`ANALYSIS_STOP_GRACE`）が経過しても、`bestmove` を返していない。V6 の `noAnswer` が該当する

## イベント

| ID  | 名前                               | 発生元                               |
| --- | ---------------------------------- | ------------------------------------ |
| E1  | 起動の設定が変わる                 | `equalRuntime` が偽になる            |
| E2  | プリセットの選択を解除する         | 利用者（`desiredRuntime` が `null`） |
| E3  | 検討を開始する操作                 | 利用者（`startAnalysis`）            |
| E4  | 検討を中断する操作                 | 利用者（`stopAnalysis`）             |
| E5  | 起動が成功する                     | `initialize_success`                 |
| E6  | 起動が失敗する                     | `initialize_error`                   |
| E7  | 「起動を中止」を押す               | 利用者（`cancelStart`）              |
| E8  | 盤の局面が変わる                   | `currentSfen` が別の局面になる       |
| E9  | 探索が自分で完了する               | `analysis-complete`                  |
| E10 | `stop` に `bestmove` を返す        | エンジン                             |
| E11 | `stop` の上限が経過する            | `ANALYSIS_STOP_GRACE`                |
| E12 | エンジンのプロセスが終了する       | `engine-exited`                      |
| E13 | 起動し直す操作                     | 利用者（`initialize`）               |
| E14 | 盤の局面がなくなる                 | `currentSfen` が `null` になる       |
| E15 | エンジンに書き込めない             | `WRITE_TIMEOUT`、出力の終了          |
| E16 | Rust が検討の開始を拒否する        | `StartRefusalReason::Refused`        |
| E17 | エンジンがないプリセットを選択する | `presetIncomplete` が真になる        |
| E18 | 番号が古い結果と通知が届く         | `lastRequestRef` と異なる番号        |

- E1 は、選択したプリセットを切り替えた場合と、プリセットを保存した場合に発生する。`equalRuntime` が比較する値は、エンジンのパス、評価関数のパス、定跡のパス、定跡を検討で使用するかどうか、オプションの値である。終了条件だけを変更して保存した場合は、E1 にならない。新しいプリセットにエンジンのパスがない場合は E17 である
- E3 と E4 は、ドックの見出しのボタンと、`analysis.toggle` のコマンドのキーで発生する。E4 には、詰み探索の開始を含める。詰み探索は、検討を開始する指示がある場合に、開始の前に `stopAnalysis` を呼び出す
- E5 と E6 は、最後に発行した番号（`lastRequestRef`）の起動の結果だけを指す。E10、E11、E12、E15 のイベントも、最後の番号のプロセスのイベントだけを指す。番号が古い結果と通知は E18 である。番号は、起動、エンジンの終了、「起動を中止」のたびに発行する
- E7 のボタンは、起動の開始から30秒（`SLOW_START_MS`）が経過すると、ドックの見出しと通知のバーに表示する
- E9 が発生するのは、エンジンが自分で `bestmove` を返した場合だけである。検討が送る `go` は `go infinite` だけである
- E11 と E15 は、Rust が、Tauri コマンドの結果と、イベント（`engine-unresponsive`）の2つで伝える。2つが届く順序は決定していない。遷移の節には、2つが届いた後の状態を記載する。E10 は、V3 と V4 では Tauri コマンドの結果で届く。V6 では、E11 の後にエンジンが遅れて `bestmove` を返した場合に、Rust が発行するイベント（`engine-answered`）で届く
- E13 の発生元は3つである。ドックの見出しの「再起動」と「もう一度起動」。エンジンの失敗の通知の「再起動」と「もう一度起動」。検討の開始の拒否の通知（E16）の「再起動」である。どれも `initialize` を呼び出す
- E14 は、棋譜を閉じた場合と、検討盤の局面が反則で、エンジンに送る局面がない場合に発生する（`src/app/providers/gates/AnalysisPositionGate.tsx`）。別の棋譜を開いた場合は E8 である
- E16 は、Rust が `Refused` で拒否した場合だけを指す。エンジンがない場合の拒否（`NoEngine`）と、エンジンに書き込めない場合の拒否（`Unreachable`）は、E16 ではない
- 次のイベントは、表のイベントにしない
  - `AnalysisProvider` のアンマウント: セッションを保持している場合は、セッションを指定しない停止を、Rust に1回送る。`EngineProvider` は、アンマウントでエンジンを終了させない。ワークスペースが未設定になった場合は、`RequireRootDir` が最初の画面に移動して、2つの provider をアンマウントする
    - テスト: 「検討中にunmount されたら、セッションを指さない停止を送る」「検討していないままunmount されたら、停止を送らない」
  - ドックのタブの移動: 2つの provider はドックの外側（`src/app/providers/RuntimeProviders.tsx`）にあるので、状態の語と、検討を開始する指示は変わらない
  - 同じ値の設定の受け取り: 選択しているプリセットと同じ値のプリセットを選択し直した場合は、起動し直さない
    - テスト: エンジンの `provider.test.tsx` の「起動済みで同じ値の設定が来ても、起動し直さない」「起動中に同じ値の設定が来ても、起こし直さない」「同じ値の設定が来ても、失敗したまま再トライしない」
  - イベントのリッスンの失敗: 検討の結果のイベントをリッスンできなかった場合は、V2×E3 に記載する。エンジンのイベント（`engine-exited`、`engine-unresponsive`、`engine-answered`）をリッスンできなかった場合は、`console.error` に記録するだけである。E10、E11、E12、E15 のイベントが届かなくなる
- 条件が成立しなくなるイベントは E2、E12、E14、E17 である。値を変更しない再初期化は、ドックのタブの移動と、同じ値の設定の受け取りである。処理の途中での利用者の操作は、V1 の E1、E3、E4、E7、E8 と、V3 と V4 の E8、E14 である。処理の失敗は E6、E11、E15、E16 と、イベントのリッスンの失敗である

## 遷移

テストは、指定がない場合は `src/entities/analysis/model/__tests__/provider.test.tsx` にある。他のテストは、ファイルの名前を記載する。Rust のテストは、指定がない場合は `src-tauri/src/engine/analysis/coordinator.rs` にある。

- エンジンの `provider.test.tsx`: `src/entities/engine/model/__tests__/provider.test.tsx`
- `engineStatus.test.ts`: `src/entities/analysis/lib/__tests__/engineStatus.test.ts`
- `notReadyReason.test.ts`: `src/entities/engine/lib/__tests__/notReadyReason.test.ts`
- `notReadyReason.test.tsx`: `src/entities/engine/model/__tests__/notReadyReason.test.tsx`
- 検討の `reducer.test.ts`: `src/entities/analysis/model/__tests__/reducer.test.ts`
- `analysisControlsStatus.test.tsx` と `mateSearchPane.test.tsx`: `src/widgets/analysis-pane/ui/__tests__/`
- `useAnalysisCommands.test.tsx`: `src/widgets/analysis-pane/model/__tests__/`
- `engineFailureBridge.test.tsx` と `analysisRefusalBridge.test.tsx`: `src/app/providers/bridges/__tests__/`
- `analyzer.rs`: `src-tauri/src/engine/analysis/analyzer.rs`

### 全部の状態

- E17: エンジンのプロセスがある場合は、検討から外して、プールに待機させる。`notReadyReason` が `failed` になり、V8 に遷移する。V8 の場合は V8 のままである。検討を開始する指示は解除しない。通知のバーに、「設定を開く」のボタンがある通知を表示する
  - テスト: `src/entities/engine/lib/__tests__/lifecycleStep.test.ts` の「設定が外れたら、未起動でなければ止める」、`notReadyReason.test.ts` の「プリセットが未完成なら failed」、`engineStatus.test.ts` の「選んだプリセットが未設定なら起動失敗」、`src/app/providers/__tests__/providerGates.test.tsx` の「選んだプリセットが組めていなければ、未設定と伝える」、`engineFailureBridge.test.tsx` の「設定へ送る帯を出し、もう一度起動は出さない」。関数ごとのテストである。起動済みのエンジンが E17 で V8 になるまでを、1件で検査するテストはない
- E18: 破棄する。状態を変更しない
  - テスト: エンジンの `provider.test.tsx` の「古い起動のプロセスの終わりは捨てる」「古い起動の知らせは捨てる」「起動中に設定が変わったら、その設定で起動し直す」「起動をやめたら、同じ設定では起動し直さずに止まる」「停止の往復中に撃った起動を、停止の結果で撃ち直さない」

### V0（エンジンなし）

- E1: 新しい設定で起動を開始する。V1 に遷移する
  - テスト: `src/entities/engine/lib/__tests__/lifecycleStep.test.ts` の「未起動なら起動する」、エンジンの `provider.test.tsx` の「停止の往復中に撃った起動を、停止の結果で撃ち直さない」
- E2: 発生しない。選択しているプリセットがない
- E3: 発生しない。「検討を開始」のボタンは無効で、キーの操作も実行しない
  - テスト: `analysisControlsStatus.test.tsx` の「エンジンが無ければ ▶ を押せない」、`useAnalysisCommands.test.tsx` の「%s ときは何も起きない」
- E4: 発生しない。検討を開始する指示がないので、ボタンは「検討を開始」である。詰み探索の開始も `stopAnalysis` を呼び出さない
- E5、E6、E7: 発生しない。実行中の起動がない。選択を解除する前に開始した起動の結果は E18 である
- E8、E14: 状態を変更しない。検討を開始する指示がないので、Rust に何も送らない。テストなし
- E9: 状態を変更しない。検討を開始する指示がない場合は、`finish_analysis` は値を変更しない
  - テスト: 検討の `reducer.test.ts` の「検討していないときの完了は何も変えない」
- E10、E11、E12、E15: 発生しない。最後の番号のエンジンのプロセスがない。選択を解除する前のプロセスの通知は E18 である
- E13: 仕様なし。検討の開始の拒否の通知（E16）が残っている場合だけ発生する。通知の「再起動」を押しても、選択しているプリセットがないので、`initialize` は何も実行しない。通知は残る
- E16: 発生しない。検討の開始を Rust に送らない

### V1（起動中）

- E1: 起動の完了を待たないで、新しい設定で起動を開始する。V1 のままである。前の起動の結果は E18 である
  - テスト: エンジンの `provider.test.tsx` の「起動中に設定が変わったら、その設定で起動し直す」、`analyzer.rs` の `a_newer_start_replaces_the_one_still_loading`
- E2: 起動を取り消して、V0 に遷移する。検討を開始する指示を解除する
  - テスト: `src/entities/engine/lib/__tests__/lifecycleStep.test.ts` の「設定が外れたら、未起動でなければ止める」、「%s になったら意思が下りる」、エンジンの `provider.test.tsx` の「停止の往復中に撃った起動を、停止の結果で撃ち直さない」、`analyzer.rs` の `stopping_while_loading_cancels_and_leaves_nothing`。「%s になったら意思が下りる」は、V3 から `notReadyReason` を `no-engine` に変更して検査する
- E3: V1 のままで、検討を開始する指示を設定する。起動の開始から30秒が経過した後は、ボタンが「起動を中止」になるので、E3 と E4 は発生しない。ボタンは「検討を中断」になる。Rust は、起動の完了を待ってから、探索を開始する。Rust に実行中の起動がない場合は、Rust が開始を `NoEngine` で拒否する。フロントエンドは指示を保持して、E5 の後に開始を送り直す。拒否の通知は表示しない
  - テスト: 「起動中に ▶ を押すと断らず、Rust が起動の終わりを待って読み始める」「エンジンが無いと断られたら、断りを立てずに検討の意思を残す」、`engineStatus.test.ts` の「起動を待っている間は、検討の意思があっても起動中」、`analysisControlsStatus.test.tsx` の「起動中は ▶ のままで、押すと ■ の意思が立つ」、`a_start_waits_for_the_engine_being_started`
- E4: 検討を開始する指示を解除する。V1 のままである。E5 の後も探索を開始しない
  - テスト: 「起動中に ■ を押すと意思が下り、起動しても読まない」、`src/widgets/analysis-pane/ui/__tests__/analysisControlsActions.test.tsx` の「起動を待って読み始める前に押しても、中断する」
- E5: 検討を開始する指示がない場合は V2 に遷移する。指示がある場合は、盤の局面の探索を開始して、V3 に遷移する。E12 を先に受け取っていた場合は V7 に遷移する
  - テスト: 「エンジンを待つ間は頼まず、起動が通ったら同じ局面でもう一度頼む」「起動中に ■ を押すと意思が下り、起動しても読まない」、エンジンの `provider.test.tsx` の「起動の応答より先に終わりが届いても、起動済みと言わない」
- E6: V8 に遷移する。検討を開始する指示は解除しない。通知のバーに、失敗の種類ごとの文を表示する
  - テスト: エンジンの `provider.test.tsx` の「失敗の種類を state に載せる」、`engineFailureBridge.test.tsx` の「起動中から失敗へ落ちたときに出す」、`engineStatus.test.ts` の「起動に失敗したら、検討の意思があっても検討中と言わない」
- E7: 起動の開始から30秒が経過した後だけ発生する。起動を取り消して、V8（「起動を中止しました」）に遷移する。検討を開始する指示を解除する。後で届いた起動の結果は E18 である
  - テスト: エンジンの `provider.test.tsx` の「起動をやめたら、同じ設定では起動し直さずに止まる」、「%s になったら意思が下りる」、`src/widgets/analysis-pane/ui/__tests__/analysisControlsActions.test.tsx` の「起動が長引いたら、起動を中止のボタンが起動を取り消す」、`engineFailureBridge.test.tsx` の「起動中が長引いたら、止めるボタンを持つ帯を出す」、`engineStatus.test.ts` の「中止した回は起動失敗と言わない」。「%s になったら意思が下りる」は、V3 から `notReadyReason` を `cancelled` に変更して検査する
- E8: V1 のままである。起動を待っている間は、Rust に開始を送らない。E5 の後に、最後の局面の探索を開始する
  - テスト: 「エンジンを待つ間に盤が動いたら、起動が通ったときに動いた先の局面で頼む」。Rust がエンジンがないと拒否した後の、局面の移動を検査する
- E9: 状態の語は変わらない。`engineStatusOf` は、起動の状態を、検討の完了より先に判定する。テストなし
- E10、E11、E15: 発生しない。Rust がこの3つを通知するのは、起動が成功した後のプロセスだけである。起動の途中で書き込めなかった場合は E6 になる。起動し直す前のプロセスの通知は E18 である
- E12: 終了の通知を保持する。V1 のままである。その後に E5 が届いた場合は、V2 ではなく V7 に遷移する。起動の途中でプロセスが終了して、起動が失敗した場合は E6 である
  - テスト: エンジンの `provider.test.tsx` の「起動の応答より先に終わりが届いても、起動済みと言わない」
- E13: 検討の開始の拒否の通知（E16）が残っている場合だけ発生する。新しい番号で起動を開始する。V1 のままである。テストなし

### V2（待機中）

- E1: プロセスを検討から外して（プールに待機させる）、新しい設定で起動を開始する。V1 に遷移する。停止の結果を待っている間も V1 である
  - テスト: `src/entities/engine/lib/__tests__/lifecycleStep.test.ts` の「%s は別の設定なら再起動する」、`notReadyReason.test.tsx` の、起動し直している間に `no-engine` にならないことを検査するテスト
- E2: プロセスを検討から外して（プールに待機させる）、V0 に遷移する
  - テスト: `src/entities/engine/lib/__tests__/lifecycleStep.test.ts` の「設定が外れたら、未起動でなければ止める」、エンジンの `provider.test.tsx` の「起動と停止に、呼ぶたびに上がる番号を付ける」、`notReadyReason.test.ts` の「選んでいなければ、phase や失敗によらず no-engine」
- E3: 盤の局面を Rust に送って、V3 に遷移する。盤に局面がない場合は、ボタンが無効である。検討の結果のイベントをリッスンできなかった場合は、Rust に送らないで、通知のバーに「検討の結果を受け取れません。アプリを再起動してください。」を表示する。この場合は V2 のままである
  - テスト: 「▶ で盤の局面を Rust へ渡し、セッションを持って検討中になる」「セッションが返る前に語が変わり、セッションが返っても局面の追従と重ならない」「結果の購読に失敗したら、断りを立て、▶ を押しても開始を頼まない」、`engineStatus.test.ts` の「▶ を押した時点で検討中」、`analysisControlsStatus.test.tsx` の「検討していなければ ▶、局面が無ければ押せない」
- E4: 発生しない。ボタンは「検討を開始」である。詰み探索の開始も `stopAnalysis` を呼び出さない
- E5、E6、E7: 発生しない。実行中の起動がない
- E8: 状態を変更しない。検討を開始する指示がないので、Rust に何も送らない
  - テスト: 「検討中に棋譜を閉じて開き直すと、セッションを返し、待機中で読み始めない」。棋譜を開き直して、盤に局面が戻る場合を検査する
- E9: 状態を変更しない。検討を開始する指示がない場合は、`finish_analysis` は値を変更しない
  - テスト: 検討の `reducer.test.ts` の「検討していないときの完了は何も変えない」
- E10: 発生しない。`stop` を受け取って、`bestmove` を返していない探索がない
- E11、E15: V6 に遷移する。中断の操作（V4）で送った `stop` についてのイベントが、中断の Tauri コマンドの結果より後に届いた場合に発生する
  - テスト: エンジンの `provider.test.tsx` の「unresponsive になり、使えなくなり、理由が残る」、`engineStatus.test.ts` の「応答なしの間は、検討の意思があっても検討中と言わない」
- E12: V7 に遷移する。通知のバーに「エンジンが終了しました」を表示する
  - テスト: エンジンの `provider.test.tsx` の「最後の起動のプロセスが終わったら exited になり、使えなくなる」、`engineFailureBridge.test.tsx` の「文と再起動のボタンを出し、段階を抜けたら引っ込める」、`an_engine_that_exits_while_idle_is_reported`
- E13: 検討の開始の拒否の通知（E16）の「再起動」を押した場合だけ発生する。起動を開始して、V1 に遷移する。Rust は、同じ設定のプロセスが探索していない場合は、プロセスを終了させないで、前の起動の結果を返す。E5 の後に、拒否の通知を閉じる
  - テスト: `analysisRefusalBridge.test.tsx` の「%s は再起動のボタンを添える」、「エンジンが戻ったら断りが消える」、`analyzer.rs` の `the_engine_is_kept_for_the_same_settings_and_parked_for_others`
- E14: 状態を変更しない。検討を開始する指示と、保持しているセッションがないので、Rust に何も送らない。テストなし
- E16: 発生しない。検討の開始を Rust に送っていない。「検討を開始」を押した後の拒否は、V3 で届く

### V3（検討中）

- E1: プロセスを検討から外して（プールに待機させる）、新しい設定で起動を開始する。V1 に遷移する。検討を開始する指示は解除しない。Rust は、探索中のエンジンに `stop` を送って、`bestmove` を3秒まで待つ。返らない場合は、`quit` を送らないでプロセスを終了させる。V6 にはしない。E5 の後に、盤の局面の探索を開始する
  - テスト: 「%s を経て戻ると、同じ局面を押し直さずに読み直し、前のセッションへ停止を送らない」、`shutting_down_during_a_silent_search_ends_the_engine`、`a_light_value_change_during_analysis_keeps_the_engine`
- E2: プロセスを検討から外して（プールに待機させる）、V0 に遷移する。検討を開始する指示を解除する。Rust の処理は E1 と同じである
  - テスト: 「%s になったら意思が下りる」、`engineStatus.test.ts` の「選択が外れたら、前の失敗の状態が消える前でもエンジンなし」
- E3: 発生しない。ボタンは「検討を中断」である
- E4: セッションを保持している場合は、そのセッションの停止を Rust に送って、V4 に遷移する。開始の結果を待っている場合は、検討を開始する指示を解除して、V2 に遷移する。後で届いたセッションは解放する。詰み探索の開始も、同じ処理を呼び出す
  - テスト: 「■ は持っているセッションを指して止め、止まるまで検討中のまま押せず、止まったら待機中」「▶ の応答待ちで止めたら、後から返ってきたセッションを返して始めない」「局面の追従の応答待ちで止めたら、後から返ってきたセッションを返して再開しない」、`src/widgets/analysis-pane/ui/__tests__/analysisControlsActions.test.tsx` の「検討中に押すと中断する」、`a_mate_search_stops_the_analysis_first_and_keeps_its_engine`
- E5、E6、E7、E13: 発生しない。実行中の起動がない。ドックの見出しのボタンは「検討を中断」である
- E8: V3 のままである。移動から100ミリ秒（`restartDebounceMs`）の後に、最後の局面の開始を Rust に送る。Rust は `stop` を送って、エンジンが `bestmove` を返してから、次の `position` と `go infinite` を送る
  - テスト: 「検討中のまま、最後の局面だけを読む」「盤を1手進めてすぐ戻したら、もう一度は頼まない」、`a_position_during_a_search_goes_out_only_after_the_stop`
- E9: セッションを解放して、V5 に遷移する。候補手は残る。別のセッションの完了は反映しない
  - テスト: 「完了になり、候補手が残り、セッションを持たない」「別のセッションの完了では終わらない」、`engineStatus.test.ts` の「読み終えた局面のままなら検討完了」、`a_search_the_engine_ended_itself_is_reported_and_frees_the_seat`
- E10: V3 のままである。局面の移動（E8）で送った `stop` に、エンジンが `bestmove` を返した場合である。Rust は、次の局面の `position` と `go infinite` を送る。この `bestmove` は、探索の完了（E9）として通知しない
  - テスト: `a_position_during_a_search_goes_out_only_after_the_stop`、`the_answer_to_a_stop_is_not_a_completion`
- E11: V6 に遷移する。局面の移動（E8）で送った `stop` に、エンジンが3秒の間 `bestmove` を返さなかった場合である。Rust は開始を `Unreachable` で拒否して、次の局面を送らない。検討を開始する指示は解除しない。拒否の通知は表示しない
  - テスト: 「局面の追従なら応答なしにし、検討を切らず、断りも立てない」、`an_engine_that_does_not_answer_stop_gets_no_next_position`、`engineFailureBridge.test.tsx` の「%s の文と再起動のボタンを出し、段階を抜けたら引っ込める」
- E12: V7 に遷移する。検討を開始する指示は解除しない。保持しているセッションを解放する
  - テスト: `an_engine_that_exits_during_a_search_is_reported_with_its_start`、エンジンの `provider.test.tsx` の「最後の起動のプロセスが終わったら exited になり、使えなくなる」、`engineStatus.test.ts` の「エンジンが終了したら、検討の意思があっても検討中と言わない」
- E14: 検討を開始する指示を解除して、V2 に遷移する。保持しているセッションの停止を、結果を待たないで Rust に送る。`stopping` を真にしないので、V4 にはならない。開始の結果を待っている場合は、後で届いたセッションを解放する
  - テスト: 「検討中に棋譜を閉じて開き直すと、セッションを返し、待機中で読み始めない」「▶ の応答待ちで局面が無くなったら、返ってきたセッションを返して始めない」
- E15: V6 に遷移する。開始の `position` と `go` を書き込めなかった場合である。検討を開始する指示は解除しない。拒否の通知は表示しない
  - テスト: 「▶ でも断りを立てず、検討の意思を残し、応答なしから戻ったら読み直す」、`a_start_that_could_not_be_written_says_so`、`an_engine_that_stops_reading_is_reported_as_unwritable`
- E16: 検討を開始する指示を解除して、V2 に遷移する。通知のバーに「検討を続けられません」を表示する。本文は2つである。「検討を開始」の後の拒否では「検討を開始できませんでした。再起動してください。」である。局面の移動の後と、エンジンの復帰の後の拒否では「検討を再開できませんでした。再起動してください。」である
  - テスト: 「Rust が断ったら、断りを立てて投げる」「断られたら語が戻る」「局面の追従が断られたら、検討を切って再開の断りを立てる」、`analysisRefusalBridge.test.tsx` の「%s は再起動のボタンを添える」

### V4（検討中、中断の完了を待っている）

V4 は、セッションを保持していて、停止の Tauri コマンドの結果を待っている間だけである。

- E1: 状態の語が「起動中…」になる（V1）。プロセスを検討から外す処理は、実行中の停止の完了を待つ。停止が完了した時点で、検討を開始する指示を解除する。E5 の後は V2 である。テストなし
- E2: V0 に遷移する。検討を開始する指示を解除する。テストなし
- E3、E4: 発生しない。「検討を中断」のボタンは無効で、キーの操作も実行しない
  - テスト: `analysisControlsStatus.test.tsx` の「中断を頼んだ後は、語が検討中のまま ■ を押せない」、`src/widgets/analysis-pane/ui/__tests__/analysisControlsActions.test.tsx` の「中断を頼んだ後は押せない」、`useAnalysisCommands.test.tsx` の「%s ときは何も起きない」
- E5、E6、E7、E13、E16: 発生しない。実行中の起動と、Rust に送った開始がない
- E8: V4 のままである。次の局面の開始を Rust に送らない
  - テスト: 「■ の答えを待つ間に盤が動いても、次の局面の開始を頼まない」
- E9: 中断の `stop` より先に、エンジンが自分で `bestmove` を返した場合である。状態の語が「検討完了」になり、ボタンは無効のままである。停止の完了で V2 に遷移する。テストなし
- E10: 検討を開始する指示を解除して、V2 に遷移する
  - テスト: 「■ は持っているセッションを指して止め、止まるまで検討中のまま押せず、止まったら待機中」、`the_answer_to_a_stop_is_not_a_completion`
- E11: V6 に遷移する。検討を開始する指示を解除する。通知のバーに「エンジンが中断の指示に応答しません」を表示する
  - テスト: `an_engine_that_does_not_answer_stop_gets_no_next_position`、エンジンの `provider.test.tsx` の「unresponsive になり、使えなくなり、理由が残る」、`engineFailureBridge.test.tsx` の「%s の文と再起動のボタンを出し、段階を抜けたら引っ込める」
- E12: V7 に遷移する。検討を開始する指示を解除する。Rust は、`stop` を受け取って終了したエンジンの停止を、成功として返す
  - テスト: `an_engine_that_exits_on_stop_is_stopped`、エンジンの `provider.test.tsx` の「最後の起動のプロセスが終わったら exited になり、使えなくなる」
- E14: 検討を開始する指示を解除して、V2 に遷移する。同じセッションの停止を、結果を待たないで、もう一度 Rust に送る。テストなし
- E15: V6 に遷移する。検討を開始する指示を解除する。停止の Tauri コマンドが失敗した場合は、フロントエンドが `reportUnreachable` で `phase` を `unresponsive` にする
  - テスト: 「■ が届かなければ応答なしにし、表示は停止中にしたうえで投げ返す」

### V5（検討完了）

- E1: プロセスを検討から外して（プールに待機させる）、新しい設定で起動を開始する。V1 に遷移する。検討を開始する指示は解除しない。E5 の後に、盤の局面の探索を開始する。テストなし
- E2: プロセスを検討から外して（プールに待機させる）、V0 に遷移する。検討を開始する指示を解除する。テストなし
- E3: 発生しない。ボタンは「検討を中断」である
  - テスト: `analysisControlsStatus.test.tsx` の「検討完了は ■ で、押すと中断する」
- E4: 検討を開始する指示を解除して、V2 に遷移する。セッションは完了の時点で解放しているので、Rust に停止を送らない
  - テスト: 「完了になり、候補手が残り、セッションを持たない」、`analysisControlsStatus.test.tsx` の「検討完了は ■ で、押すと中断する」
- E5、E6、E7、E13、E16: 発生しない。実行中の起動と、Rust に送った開始がない
- E8: V3 に遷移する。状態の語は、次の探索を開始する前に「検討中」になる。100ミリ秒の後に、新しい局面の開始を Rust に送る
  - テスト: 「局面を動かすと、押さずに読み始める」、`engineStatus.test.ts` の「局面を動かしたら、次の探索が始まる前でも検討完了と言わない」
- E9、E10、E11、E15: 発生しない。探索は完了している。アプリは、V5 のエンジンに何も書き込まない
- E12: V7 に遷移する。検討を開始する指示は解除しない
  - テスト: `engineStatus.test.ts` の「エンジンが終了したら、検討の意思があっても検討中と言わない」、`an_engine_that_exits_while_idle_is_reported`
- E14: 検討を開始する指示を解除して、V2 に遷移する。Rust に停止を送らない
  - テスト: 「検討完了で棋譜を閉じて開き直しても、読み始めない」

### V1、V6、V7、V8（エンジンを使用できない4つの状態で同じ動作）

`AnalysisProvider` は、この4つの状態を区別しない。使用する値は、`phase` が `ready` かどうかと、`notReadyReason` が `no-engine` または `cancelled` かどうかだけである。

- E14: 検討を開始する指示を解除する。状態の語は変わらない。保持しているセッションがないので、Rust に停止を送らない
  - テスト: 「エンジンが居ない間に棋譜を閉じても、検討は入っていない状態に戻る」。V7 で検査する
- E16: エンジンを使用できない場合の開始は、Rust が `NoEngine` または `Unreachable` で拒否するので、発生しない。ただし、V3 で送った開始の結果を待っている間に、エンジンを使用できなくなった場合は、`Refused` の拒否が届く場合がある。どちらの場合も、フロントエンドは、検討を開始する指示を保持して、拒否の通知を表示しない
  - テスト: 「▶ の往復の間にエンジンが落ちたら、断らず意思を残し、次のエンジンでもう一度頼む」「エンジンが無いと断られたら、断りを立てずに検討の意思を残す」、`a_start_without_an_engine_is_refused_as_no_engine`、`an_engine_that_does_not_answer_stop_gets_no_next_position`

### V6、V7、V8（文字のボタンを表示する3つの状態で同じ動作）

- E3: 発生しない。ドックの見出しのボタンは「再起動」「もう一度起動」「設定を開く」のどれかで、キーの操作も実行しない。詰み探索が候補手の表示を使用している間の「検討を開始」は、詰み探索の表示を閉じるだけで、検討を開始しない
  - テスト: `analysisControlsStatus.test.tsx` の「%s は再起動になり、■ が残らない」「%s はもう一度起動になる」「押しても直らない種類は設定を開くになる」、`useAnalysisCommands.test.tsx` の「%s ときは何も起きない」、`mateSearchPane.test.tsx` の「検討のエンジンが %s なら、▶ は表を返すだけで検討を始めない」
- E4: ドックの見出しに「検討を中断」のボタンはない。検討を開始する指示がある状態で、詰み探索を開始した場合に発生する。指示を解除する。状態の語は変わらない。保持しているセッションがないので、Rust に停止を送らない
  - テスト: 「エンジンが落ちた後に ■ を押しても、前のエンジンのセッションへ停止を送らない」。V7 で検査する
- E5、E6、E7: 発生しない。同じ設定では、自動で起動し直さない。起動し直すのは E1 と E13 だけで、その後は V1 である
  - テスト: エンジンの `provider.test.tsx` の「同じ設定のままでは自分で起動し直さない」「同じ値の設定が来ても、失敗したまま再トライしない」
- E8: 状態の語は変わらない。エンジンに `position` と `go` を送らない。検討を開始する指示がある場合は、指示を保持する。エンジンが復帰した後（V6 の E10、または E13 の後の E5）に、盤の局面の探索を開始する
  - テスト: 「エンジンを待つ間に盤が動いたら、起動が通ったときに動いた先の局面で頼む」、`an_engine_that_does_not_answer_stop_gets_no_next_position`。1つ目のテストは、Rust がエンジンがないと拒否した後の、局面の移動を検査する。この3つの状態で局面を移動するテストはない

### V6（応答なし）

- E1: 応答しないプロセスを、`quit` を送らないで終了させて、新しい設定で起動を開始する。V1 に遷移する。検討を開始する指示は解除しない
  - テスト: エンジンの `provider.test.tsx` の「別の設定になれば落として起動し直す」、`src/entities/engine/lib/__tests__/lifecycleStep.test.ts` の「%s は別の設定なら再起動する」。記載したテストは、検討を開始する指示を検査しない。`quit` を送らないことは、`coordinator.rs` の `restarting_an_unresponsive_engine_kills_it_without_quit` が検査する
- E2: プロセスを終了させて、V0 に遷移する。検討を開始する指示を解除する
  - テスト: `src/entities/engine/lib/__tests__/lifecycleStep.test.ts` の「設定が外れたら、未起動でなければ止める」、`notReadyReason.test.ts` の「選んでいなければ、phase や失敗によらず no-engine」。記載したテストは、検討を開始する指示を検査しない
- E9: 状態の語は変わらない
  - テスト: `engineStatus.test.ts` の「応答なしの間は、検討の意思があっても検討中と言わない」
- E10: `phase` が `ready` に戻る。エンジンを起動し直さない。検討を開始する指示がない場合は V2 に遷移する。指示がある場合は、盤の局面の探索を開始して、V3 に遷移する。通知を閉じる
  - テスト: エンジンの `provider.test.tsx` の「遅れて答えが来たら起動済みへ戻り、起動し直さない」、「▶ でも断りを立てず、検討の意思を残し、応答なしから戻ったら読み直す」、`a_late_answer_lets_the_next_position_through`
- E11: 発生しない。Rust は、`bestmove` を返していないエンジンに、`stop` を送り直さない
  - テスト: `an_engine_that_does_not_answer_stop_gets_no_next_position`
- E12: V7 に遷移する
  - テスト: エンジンの `provider.test.tsx` の「終了が届いたら exited へ移る」
- E13: 起動を開始して、V1 に遷移する。Rust は、`stop` に `bestmove` を返していないプロセスを、`quit` を送らないで終了させる。検討を開始する指示は解除しない。E5 の後に、指示がある場合は、盤の局面の探索を開始する
  - テスト: `restarting_an_unresponsive_engine_kills_it_without_quit`、`engineFailureBridge.test.tsx` の「%s の文と再起動のボタンを出し、段階を抜けたら引っ込める」、`analysisControlsStatus.test.tsx` の「%s は再起動になり、■ が残らない」
- E15: V6 のままである。理由（`unresponsiveReason`）は変更しない。エンジンが直前に返した行を保持していない場合だけ、イベントの行を保持する
  - テスト: エンジンの `provider.test.tsx` の「呼び出し側が先に応答なしにしても、遅れて届く知らせの出力を受ける」

### V7（エンジン終了）

- E1: 新しい設定で起動を開始する。V1 に遷移する。検討を開始する指示は解除しない
  - テスト: エンジンの `provider.test.tsx` の「別の設定になれば起動し直す」、`src/entities/engine/lib/__tests__/lifecycleStep.test.ts` の「%s は別の設定のときだけ起動する」。記載したテストは、検討を開始する指示を検査しない
- E2: V0 に遷移する。検討を開始する指示を解除する
  - テスト: エンジンの `provider.test.tsx` の「選択が外れたら止めて idle へ戻す」。記載したテストは、検討を開始する指示を検査しない
- E9、E10、E11、E12: 発生しない。エンジンのプロセスがない
- E13: 起動を開始して、V1 に遷移する。検討を開始する指示は解除しない。E5 の後に、指示がある場合は、盤の局面の探索を開始する
  - テスト: エンジンの `provider.test.tsx` の「再起動する（initialize）で起動し直せる」、`src/widgets/analysis-pane/ui/__tests__/analysisControlsActions.test.tsx` の「エンジンが終わったら、再起動のボタンが起こし直す」、「%s を経て戻ると、同じ局面を押し直さずに読み直し、前のセッションへ停止を送らない」
- E15: V7 のままである。reducer は、`phase` が `ready` の場合だけ、`phase` を `unresponsive` にする。テストなし

### V8（起動失敗、起動を中止しました）

- E1: 新しい設定で起動を開始する。V1 に遷移する。検討を開始する指示は解除しない
  - テスト: エンジンの `provider.test.tsx` の「設定を直せば、失敗したままでも起動し直す」、`src/entities/engine/lib/__tests__/lifecycleStep.test.ts` の「%s は別の設定のときだけ起動する」。記載したテストは、検討を開始する指示を検査しない
- E2: V0 に遷移する。検討を開始する指示を解除する。失敗の通知を閉じる
  - テスト: `notReadyReason.test.tsx` の「壊れたプリセットの選択を外したら、その瞬間から「選んでください」になる」、`engineStatus.test.ts` の「選択が外れたら、前の失敗の状態が消える前でもエンジンなし」。記載したテストは、検討を開始する指示を検査しない
- E9、E10、E11、E12、E15: 発生しない。エンジンのプロセスがない
- E13: ボタンが「もう一度起動」の場合だけ発生する。起動を開始して、V1 に遷移する。E5 の後に、検討を開始する指示がある場合は、盤の局面の探索を開始する。ボタンが「設定を開く」になる場合は2つである。プリセットの値またはパスに、エンジンに送れない文字がある失敗（`invalidValue`）と、選択したプリセットにエンジンのパスがない場合である
  - テスト: `engineFailureBridge.test.tsx` の「「もう一度起動」は起動し直す」、`analysisControlsStatus.test.tsx` の「%s はもう一度起動になる」「押しても直らない種類は設定を開くになる」、「%s を経て戻ると、同じ局面を押し直さずに読み直し、前のセッションへ停止を送らない」

## 不変条件

1. 「検討中」の語を表示している間は、エンジンが探索しているか、`stop` の `bestmove` を待つ3秒の上限の中にある。終了したエンジン、応答しないエンジン、起動していないエンジンに「検討中」を表示しない。`engineStatusOf` が、エンジンの状態を、検討を開始する指示より先に判定する。検査するテストは、`engineStatus.test.ts` の「応答なしの間は、検討の意思があっても検討中と言わない」と「エンジンが終了したら、検討の意思があっても検討中と言わない」である
2. 探索中のエンジンに、次の `position` と `go` を送らない。`stop` を送って、エンジンが `bestmove` を返した後に送る。`bestmove` が3秒の間返らない場合は、返るまで、Rust が検討の開始を拒否する。検査するテストは、`a_position_during_a_search_goes_out_only_after_the_stop`、`an_engine_that_does_not_answer_stop_gets_no_next_position`、`a_start_and_a_stop_at_once_leave_no_search_without_a_seat` である。理由は `docs/spec/features/engine-standardization.md` の「設計の判断」に記載している
3. どの状態にも、他の状態に遷移する利用者の操作がある。V1 は、プリセットの変更と、30秒の後の「起動を中止」である。V6 と V7 は「再起動」である。V8 は「もう一度起動」または「設定を開く」である
4. 検討を開始する指示がある状態で、エンジンが復帰した場合は、利用者が操作しなくても、盤の局面の探索を開始する。復帰するのは、起動の成功（E5）と、遅れて届いた `bestmove`（V6×E10）である。復帰しない場合は、V6、V7、V8 の語が残る。検査するテストは、「%s を経て戻ると、同じ局面を押し直さずに読み直し、前のセッションへ停止を送らない」である
5. 候補手の表に表示する候補手は、盤の局面の候補手だけである。状態ごとに表示する候補手は、この表ではなく `docs/spec/features/engine-standardization.md` の「候補手の表示」が定める。遷移の節の「状態を変更しない」のセルでも、候補手の表示は変わる場合がある

## 設計の判断

理由と、採用しなかった案は、`docs/spec/features/engine-standardization.md` の「設計の判断」に記載している。この節には、遷移に関係する判断だけを記載する。

- 選択したプリセットにエンジンのパスがない場合は、V0 ではなく V8 にする。V0 は、プリセットを選択していない場合だけにする。利用者が次に実行する操作が異なるためである。V0 ではプリセットを選択して、V8 では設定を修正する
- 中断の完了を待っている間（V4）は、状態の語を変更しない
- 棋譜を閉じた場合（V3×E14）は、停止の結果を待たないで V2 にする。盤に局面がないので、「検討を中断」のボタンを無効にする必要がないためである。エンジンのプロセスは、`stop` の `bestmove` を返すまで P4 である。次の検討の開始は、Rust が全部のセッションを停止してから処理する
- 検討を開始する指示は、プリセットの設定の変更、起動の失敗、エンジンの終了、エンジンに書き込めない失敗では解除しない。エンジンが復帰した時点で、利用者がもう一度押さなくても、探索を開始するためである
- プリセットの設定の変更（E1）と、プリセットの選択の解除（E2）では、エンジンが `stop` に応答しなくても V6 にしない。そのエンジンは破棄するためである
- V6 の後に、アプリはエンジンを自動で終了させない。利用者が「再起動」を押す
- Rust が検討の開始を拒否した場合（E16）の状態は追加しない。V2 にして、通知のバーに文を表示する
- 起動、エンジンの終了、「起動を中止」のたびに番号を発行して、最後の番号と異なる結果とイベントを破棄する（E18）。破棄しないと、起動し直す前のプロセスの終了が、新しいプロセスの終了として表示される
- エンジンが応答しない状態（P5）のテストは、テスト用のエンジン（`registry::script`）で作成する。テスト用のエンジンは、`stop` に `bestmove` を返さないで、`quit` を受け取っても終了しない

## 次に実施する作業

### テストを作成する

- V4×E9: `src/entities/analysis/model/__tests__/provider.test.tsx` に「中断の完了を待つ間に探索が完了しても、停止の完了で待機中になる」
- V4×E14: 同じファイルに「中断の完了を待つ間に棋譜を閉じると、待機中になる」
- V4×E1、V4×E2: 同じファイルに「中断の完了を待つ間にエンジンを使用できなくなると、停止の完了で指示を解除する」
- V5×E1: 同じファイルに「検討完了でエンジンを起動し直すと、盤の局面を探索し直す」
- V5×E2: 同じファイルに「検討完了でプリセットの選択を解除すると、指示を解除する」
- V1×E9: `src/entities/analysis/lib/__tests__/engineStatus.test.ts` に「起動を待っている間は、検討が完了していても起動中」
- V1×E13: `src/entities/engine/model/__tests__/provider.test.tsx` に「起動中に起動し直す操作を受け取ると、新しい番号で起動を開始する」
- V7×E15: `src/entities/engine/model/__tests__/reducer.test.ts` に「エンジンが終了した後は、書き込めない通知で状態を変更しない」
- E17: `src/entities/engine/model/__tests__/provider.test.tsx` に「起動済みのエンジンで、エンジンがないプリセットを選択すると、エンジンを停止して起動失敗になる」

V0×E8、V0×E14、V2×E14 のテストは作成しない。検討を開始する指示がない場合は、処理の最初で終了する。同じ分岐を、V2×E8 のテストが検査している。

### 決定する

- V0×E13: プリセットの選択を解除した場合に、検討の開始の拒否の通知を閉じるかどうかを決定する。現在は、通知が残り、「再起動」を押しても何も実行しない
- エンジンのイベントをリッスンできなかった場合に、利用者に通知するかどうかを決定する。現在は `console.error` に記録するだけで、エンジンが終了しても V7 にならない

### 画面で動作確認する

- V3×E8、V3×E10: 実際のエンジンで検討を開始して、局面を連続して移動する。状態の語が「検討中」のままで、最後の局面の候補手を表示することを確認する
- V6×E10、V6×E13: `stop` に `bestmove` を返さないエンジンで検討を中断する。3秒の後に状態の語が「応答なし」になり、「再起動」で「起動中…」の後に「待機中」になることを確認する
- V1×E7: 起動に30秒を超える時間が必要なエンジンを選択する。「起動を中止」を押すと、状態の語が「起動を中止しました」になることを確認する
