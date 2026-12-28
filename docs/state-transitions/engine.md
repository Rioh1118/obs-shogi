# 状態遷移表: 検討のエンジンの起動と終了

対象は、検討に使用するエンジンのプロセスの起動と終了である。フロントエンドの状態は `src/entities/engine/model/provider.tsx` の `EngineProvider` が保持する。値は `src/entities/engine/model/reducer.ts` の `EngineState` と、ref の `lastRequestRef`、`lastTriedRuntimeRef`、`exitedRequestRef` である。Rust の状態は `src-tauri/src/engine/analysis.rs` の `Analysis` が保持する。値は `State`（`latest`、`generation`、`starting`、`held`）である。Tauri コマンドの処理の順序は、`src-tauri/src/engine/search_turn.rs` の `SearchTurn` が決定する。エンジンの準備と待機は `src-tauri/src/engine/engines.rs` の `Engines` が、1つのプロセスとの通信は `src-tauri/src/engine/usi.rs` のアクターが、プロセスの起動と終了は `src-tauri/src/engine/process.rs` の `Processes` が処理する。

この文書は2つの表を記載する。フロントエンドの表（状態は S0 から S5、イベントは E1 から E15）と、Rust の表（状態は P0 から P4、イベントは E16 から E28）である。イベントの番号は、2つの表で続きの番号にしている。2つの表の後に、1つのプロセスとの通信（USI の状態機械の記号、アクターと所有者、書き込み、プロセスを終了させる処理、待ち時間の上限）と、テスト用のエンジンを使用するテストを記載する。

次の内容はこの表に記載しない。検討のセッションの開始、中断、結果の反映は `docs/state-transitions/analysis.md` に、状態の語の遷移は `docs/state-transitions/engine-standardization.md` に、プロセスの待機と貸し出しは `docs/state-transitions/engine-pool.md` に、対局のエンジンは `docs/state-transitions/game-session.md` に、詰み探索は `docs/state-transitions/mate-search.md` に記載している。状態の語、ボタン、通知の文は `docs/spec/features/engine-standardization.md` と `docs/spec/screens/analysis-pane.md` に記載している。

確認する動作: 設定の変更、起動と停止の結果、エンジンの終了がどの順序で発生しても、フロントエンドの状態が、Rust が保持しているプロセスの状態と一致して、利用者が次の操作を実行できるか。

## 要約

- 組み合わせは、フロントエンドの表が90個、Rust の表が65個である。「テストなし」の組み合わせは31個である（フロントエンドが23個、Rust が8個）
- フロントエンドの表で、影響が最も大きい組み合わせは S1×E7 である。起動中にプリセットの選択を解除した場合に、停止の結果で S0 に遷移することを検査するテストがない。S0 に遷移しない場合は、同じプリセットを選択し直しても、起動しない
- Rust の表で、影響が最も大きい組み合わせは P4×E24 である。`stop` に `bestmove` を返していないプロセスが自分で終了した場合に、発行するイベントを検査するテストがない。現在の動作は `EngineAnswered` と `EngineExited` の両方を発行することで、順序は決まっていない
- 停止の失敗（E8）は、全部の状態でテストがない
- 「仕様なし」の組み合わせは3個である（S0×E9、S1×E9、S2×E9）。検討の拒否の通知のバーの「再起動」を、エンジンが S0、S1、S2 の間に押した場合の動作である
- フロントエンドのテストは、Tauri コマンドとイベントを、テスト用の関数に置き換えている。Rust のテストは、テスト用のエンジンを使用する。フロントエンドと Rust の両方を実行するテストと、実際のエンジンを使用するテストはない
- 次に実施する作業は、作成するテストが21件、決定する事項が3件、画面で動作確認する事項が3件である

## 状態（フロントエンド）

| ID  | 名前           | 条件式                    | 値を設定する箇所                        |
| --- | -------------- | ------------------------- | --------------------------------------- |
| S0  | 未起動         | `phase` が `idle`         | 初期値、`shutdown` のアクション         |
| S1  | 起動中         | `phase` が `initializing` | `initialize_start`                      |
| S2  | 起動済み       | `phase` が `ready`        | `initialize_success`、`engine_answered` |
| S3  | 起動の失敗     | `phase` が `error`        | `initialize_error`                      |
| S4  | エンジンの終了 | `phase` が `exited`       | `engine_exited`                         |
| S5  | 応答なし       | `phase` が `unresponsive` | `engine_unresponsive`                   |

- 状態は `EngineState` の `phase` の6つの値である。「値を設定する箇所」の列は reducer のアクションの名前である。プロセスの情報（`engineInfo`、`activeRuntime`、`startWarnings`）は S2 と S5 で保持する。S1 では、遷移する前の値が残る（`transitionTo`）。S0、S3、S4 に遷移するアクションは、プロセスの情報を `null` と空の配列にする（`withoutProcess`）
- `isReady` は S2 と同じ意味ではない。`phase` が `ready` で、`engineInfo`、`desiredRuntime`、`activeRuntime` があり、`equalRuntime(desiredRuntime, activeRuntime)` が真の場合だけ、真になる。設定を別の値に変更した直後（S2×E3）と、プリセットの選択を解除した直後（S2×E2）は、S2 のままで `isReady` が偽になる
- 設定は `EngineProvider` のプロパティの `desiredRuntime` である。`src/app/providers/gates/EngineRuntimeGate.tsx` が、選択しているプリセットから作成した値を渡す。プリセットを選択していない場合は `null` である。2つの設定が同じかどうかは `equalRuntime` が判定する。比較する値は `docs/spec/features/engine-standardization.md` の「起動」に記載している
- 次に実行する処理は `lifecycleStepOf`（`src/entities/engine/lib/lifecycleStep.ts`）が決定する。返す値は `none`、`start`、`restart`、`shutdown` の4つである。エフェクトが、`desiredRuntime`、`phase`、`activeRuntime` のどれかが変わるたびにこの関数を呼び出して、結果に対応する `initialize()`、`restart()`、`shutdown()` を呼び出す。3つの関数が返す Promise の拒否は、エフェクトが破棄する
- `lastRequestRef` は最後のリクエストの番号である。`initialize()`、`shutdown()`、`cancelStart()` は、呼び出されるたびに番号を進める（`issueRequest`）。番号は `nextRequestNumber` が返す値で、前の番号より大きく、現在の時刻（ミリ秒）以上である
- `lastTriedRuntimeRef` は、最後に起動を開始した設定のコピーである。`initialize()` が設定する。`lifecycleStepOf` は、S1、S3、S4 では `desiredRuntime` とこの値を比較して、S2 と S5 では `desiredRuntime` と `activeRuntime` を比較する
- `exitedRequestRef` は、最後に受け取った `engine-exited` のイベントの番号と出力である。起動の結果より先にイベントが届いた場合に使用する（S1×E11）
- `slowStart` は、S1 が30秒（`SLOW_START_MS`）の間継続した場合に真になる（`useSlowStart`）。S1 ではなくなると偽になる。S1 のままで起動し直した場合（S1×E3、S1×E9）は、時間を数え直さない
- マウントした時点の状態は S0 である。設定がある場合は、最初のエフェクトが S0×E1 の処理を実行する。アンマウントでは、イベントのリスナーを解除するだけで、Rust に停止を送らない

## イベント（フロントエンド）

| ID  | 名前                       | 発生元                                  |
| --- | -------------------------- | --------------------------------------- |
| E1  | 設定が `null` から値になる | `EngineRuntimeGate` の `desiredRuntime` |
| E2  | 設定が `null` になる       | `EngineRuntimeGate` の `desiredRuntime` |
| E3  | 設定が別の値になる         | `EngineRuntimeGate` の `desiredRuntime` |
| E4  | 同じ値の設定が届く         | `EngineRuntimeGate` の `desiredRuntime` |
| E5  | 起動の成功                 | `start_analysis_engine` の成功          |
| E6  | 起動の失敗                 | `start_analysis_engine` の失敗          |
| E7  | 停止の成功                 | `shutdown_engine` の成功                |
| E8  | 停止の失敗                 | `shutdown_engine` の失敗                |
| E9  | 起動し直す操作             | `initialize()` の呼び出し               |
| E10 | 「起動を中止」を押す       | `cancelStart()` の呼び出し              |
| E11 | エンジンの終了のイベント   | `engine-exited`                         |
| E12 | 応答なしのイベント         | `engine-unresponsive`                   |
| E13 | 遅れた応答のイベント       | `engine-answered`                       |
| E14 | 番号が古い結果とイベント   | E5 から E8、E11 から E13                |
| E15 | 指示が届かない報告         | `reportUnreachable()` の呼び出し        |

- E1 から E4 は `desiredRuntime` の変化である。E3 は、`equalRuntime` が異なると判定する値に変わった場合である。E4 は、`equalRuntime` が同じと判定する、別のオブジェクトが届いた場合である。プリセットの名前だけを変更して保存した場合が、E4 に該当する
- E5 から E8 は、`engineInitializer`（`src/entities/engine/api/initializer.ts`）が呼び出す Tauri コマンドの結果である。E5 から E8 と、E11 から E13 は、番号が `lastRequestRef` と同じ場合だけを指す。番号が異なる場合は E14 である
- E8 が発生するのは、Tauri コマンドの呼び出しそのものが失敗した場合だけである。Rust の `shutdown_engine` は、常に成功を返す
- E9 の発生元は3つである。1つ目は、エンジンの失敗の通知のバーの「もう一度起動」と「再起動」である（`EngineFailureBridge`。S3、S4、S5 で表示する）。2つ目は、ドックの見出しの「もう一度起動」と「再起動」である（`AnalysisControls`。S3、S4、S5 で表示する）。3つ目は、検討の拒否の通知のバー（見出しは「検討を続けられません」）の「再起動」である（`AnalysisRefusalBridge`）。3つ目の通知は、検討の `error` がある間は、エンジンの状態に関係なく表示するので、S0、S1、S2 でも E9 が発生する
- S3 で「もう一度起動」を表示するかどうかは、失敗の種類ごとに、`ENGINE_START_FAILURE_NOTICES`（`src/entities/engine/lib/engineNotices.ts`）の `retry` が定義する。種類の一覧は `docs/spec/features/engine-standardization.md` の「起動」に記載している
- E10 の発生元は、通知のバー（見出しは「エンジンの準備に時間が掛かっています」）の「起動を中止」と、ドックの見出しの「起動を中止」である。どちらも `slowStart` が真の間だけ表示する
- E11 から E13 は、Rust が発行するイベントである。`setupEngineEventListeners`（`src/entities/engine/api/events.ts`）でリッスンする。リッスンに失敗した場合は、`console.error` に記録するだけである。その後は E11 から E13 が発生しない
- E15 は、`AnalysisProvider`（`src/entities/analysis/model/provider.tsx`）が呼び出す。呼び出すのは、Rust が検討の開始を `Unreachable` の理由で拒否した場合と、「検討を中断」の停止が失敗した場合である。番号を照合しない。`AnalysisProvider` は、リクエストを送った後にエンジンの `phase` が `ready` ではなくなったことを確認した場合は、呼び出さない（`engineGenRef`）

4種類のイベントを確認した結果は、次のとおりである。

- 条件が成立しなくなるイベント: E2（設定がなくなる）、E11（プロセスがなくなる）、E12（プロセスに指示が届かなくなる）が該当する。E2 は、全部の状態で停止を送る。E11 と E12 は、番号が同じ場合だけ反映する
- 値を変更しない再初期化: E4 は、全部の状態で何も実行しない。アンマウントとマウントでは、Rust がプロセスを保持したままになり、マウントの後の起動（S0×E1）に、同じプロセスをそのまま返す（P2×E16）。S2 の E9 も、同じ設定の起動なので、Rust は同じプロセスをそのまま返す
- 処理の途中の利用者の操作: 起動の結果を待っている間（S1）の E2、E3、E9、E10 と、停止の結果を待っている間の E1 が該当する。どちらも、番号を進めて、待っていた結果を E14 として破棄する
- 処理の失敗: E6 と E8 が該当する。E8 は、全部の状態でテストがない

## 遷移（フロントエンド）

テストは `src/entities/engine/model/__tests__/provider.test.tsx` にある。他のファイルのテストは、項目にファイルの名前を記載している。他のファイルは、`src/entities/engine/model/__tests__/reducer.test.ts`、`src/entities/engine/lib/__tests__/lifecycleStep.test.ts`、`src/entities/engine/model/__tests__/notReadyReason.test.tsx`、`src/app/providers/bridges/__tests__/engineFailureBridge.test.tsx` である。`provider.test.tsx` と `notReadyReason.test.tsx` のテストは、`engineInitializer` と、イベントのリスナーの登録を、テスト用の関数に置き換えている。`engineFailureBridge.test.tsx` のテストは `useEngine` を置き換えている。

### 全部の状態

- E14: 結果とイベントを破棄する。値を変更しない。起動の結果は `initialize()` が、停止の結果は `shutdown()` が、イベントはリスナーが、番号を `lastRequestRef` と比較する
  - テスト: 「起動中に設定が変わったら、その設定で起動し直す」（S2 で届いた、番号が古い起動の失敗）、「停止の往復中に撃った起動を、停止の結果で撃ち直さない」（S1 で届いた、番号が古い停止の成功）、「起動をやめたら、同じ設定では起動し直さずに止まる」（S3 で届いた、番号が古い起動の成功）、「古い起動のプロセスの終わりは捨てる」（S2 で届いた、番号が古い `engine-exited`）、「古い起動の知らせは捨てる」（S2 で届いた、番号が古い `engine-unresponsive`）。番号が古い停止の失敗のテストと、番号が古い `engine-answered` のテストはない

### S0（未起動）

- E1: `lifecycleStepOf` が `start` を返して、エフェクトが `initialize()` を呼び出す。番号を進めて、`lastTriedRuntimeRef` に設定のコピーを保存して、S1 に遷移する。Rust に `start_analysis_engine` を送る
  - テスト: 「起動を待っている間は使えない理由が starting のまま」、`lifecycleStep.test.ts` の「未起動なら起動する」
- E2、E3、E4: 発生しない。S0 で設定が `null` ではない期間は、エフェクトが `initialize()` を呼び出すまでの間だけである
- E5、E6、E7、E8: 発生しない。S0 では、番号が `lastRequestRef` と同じ起動と停止の結果を待っていない
- E9: 仕様なし。現在の動作は、`desiredRuntime` が `null` なので、`initialize()` が何も実行しないことである。発生するのは、プリセットの選択を解除した後に、検討の拒否の通知のバーが残っている場合である。テストなし
- E10: 発生しない。「起動を中止」は、S1 が30秒の間継続した場合だけ表示する
- E11、E12、E13: 発生しない。S0 では、最後のリクエストが停止である（マウントの直後はリクエストがない）。Rust のイベントの番号は起動のリクエストの番号なので、`lastRequestRef` と一致しない

### S1（起動中）

- E1: 発生するのは、E2 の停止の結果を待っている間だけである。設定が `lastTriedRuntimeRef` と異なる値の場合は、`initialize()` を呼び出して、番号を進める。後で届く停止の結果は E14 になり、S1 のままである。設定が同じ値の場合は、何も実行しない。E7 で S0 に遷移した後に、S0×E1 の処理を実行する
  - テスト: 「停止の往復中に撃った起動を、停止の結果で撃ち直さない」（異なる値の場合を検査する。同じ値の場合のテストはない）
- E2: `lifecycleStepOf` が `shutdown` を返して、エフェクトが `shutdown()` を呼び出す。番号を進めて、Rust に `shutdown_engine` を送る。結果が届くまで S1 のままである。Rust は進行中の起動を取り消す（P1×E17）。進行中の起動の結果は E14 になる
  - テスト: 「停止の往復中に撃った起動を、停止の結果で撃ち直さない」、`lifecycleStep.test.ts` の「設定が外れたら、未起動でなければ止める」。1つ目は、起動と停止の結果が届く順序を検査する。`shutdown()` を呼び出すことは検査しない
- E3: 起動の結果を待たないで、新しい設定で `initialize()` を呼び出す。番号を進めるので、前の起動の結果は E14 になる。S1 のままである。Rust は前の起動を取り消して、新しい設定で起動する（P1×E16）
  - テスト: 「起動中に設定が変わったら、その設定で起動し直す」、`lifecycleStep.test.ts` の「起動中は別の設定なら待たずに起動し、同じ値の設定では何もしない」
- E4: 何も実行しない。起動し直さない
  - テスト: 「起動中に同じ値の設定が来ても、起こし直さない」
- E5: `activeRuntime` に、起動を開始した時点の設定のコピーを設定して、S2 に遷移する。`exitedRequestRef` の番号が同じ場合（E11 が先に届いていた場合）は、直後に S4 に遷移する
  - テスト: 「起動した設定は、渡された設定の写しを持つ」、「起動の応答より先に終わりが届いても、起動済みと言わない」
- E6: 失敗の種類を `state.error` に設定して（`asStartFailure`）、S3 に遷移する。プロセスの情報を `null` にする
  - テスト: 「失敗の種類を state に載せる」、`reducer.test.ts` の「プロセスが無くなる遷移では、プロセスの情報を残さない」（`describe` の名前）の「起動の失敗」
- E7: S0 に遷移する。設定が `null` ではない場合（E1 で同じ値の設定が届いていた場合）は、続けて S0×E1 の処理を実行する。テストなし
- E8: E7 と同じ動作である（`shutdown()` の `finally`）。失敗は表示しない。テストなし
- E9: 仕様なし。現在の動作は、番号を進めて、同じ設定の起動を Rust に送ることである。S1 のままである。Rust は進行中の起動を取り消して、起動し直す（P1×E16）。発生するのは、検討の拒否の通知のバーが残っている場合である。テストなし
- E10: 番号を進めて、失敗の種類が `cancelled` の `initialize_error` を dispatch して、S3 に遷移する。Rust に `shutdown_engine` を送る。この停止の結果は state に反映しない。進行中の起動の結果は E14 になる
  - テスト: 「起動をやめたら、同じ設定では起動し直さずに止まる」
- E11: イベントの番号と出力を `exitedRequestRef` に保存する。`phase` は変更しない。E5 が届いた直後に S4 に遷移する
  - テスト: 「起動の応答より先に終わりが届いても、起動済みと言わない」
- E12、E13: 値を変更しない。発生するのは、起動の結果より先にイベントが届いた場合だけである。E11 と異なり、番号を保存しないので、E5 の後にも反映しない。テストなし

### S2（起動済み）

- E1: 発生するのは、E2 の停止の結果を待っている間だけである。設定が `activeRuntime` と異なる値の場合は、S2×E3 と同じ処理を実行する。設定が同じ値の場合は、何も実行しない。停止の結果が届くまで S2 のままで、`isReady` は真に戻る。E7 で S0 に遷移した後に、S0×E1 の処理を実行する。テストなし
- E2: `shutdown()` を呼び出す。番号を進めて、Rust に `shutdown_engine` を送る。結果が届くまで S2 のままである。`isReady` は、`desiredRuntime` が `null` なので、すぐに偽になる
  - テスト: 「起動と停止に、呼ぶたびに上がる番号を付ける」（停止を送ることと、番号の順序を検査する）、`lifecycleStep.test.ts` の「設定が外れたら、未起動でなければ止める」
- E3: `lifecycleStepOf` が `restart` を返して、エフェクトが `restart()` を呼び出す。`restart()` は、`shutdown()` の結果を待ってから、新しい設定で `initialize()` を呼び出す。停止の結果が届くまで S2 のままで、`isReady` はすぐに偽になる
  - テスト: `notReadyReason.test.tsx` の「起こし直しの間、一度も「選んでください」に落ちない」、`lifecycleStep.test.ts` の「%s は別の設定なら再起動する」
- E4: 何も実行しない。再起動しない。`isReady` は真のままである
  - テスト: 「起動済みで同じ値の設定が来ても、起動し直さない」
- E5、E6: 発生しない。S2 では、番号が `lastRequestRef` と同じ起動の結果を待っていない
- E7: プロセスの情報を `null` にして、S0 に遷移する。E3 の停止の場合は、`restart()` が続けて `initialize()` を呼び出して、S1 に遷移する。E2 の停止の場合は、S0 のままである
  - テスト: `notReadyReason.test.tsx` の「起こし直しの間、一度も「選んでください」に落ちない」（E3 の停止の場合を検査する。E2 の停止の結果で `phase` が `idle` になることを検査するテストはない）
- E8: S0 に遷移する（`shutdown()` の `finally`）。E3 の停止の場合は、`restart()` が `initialize()` を呼び出さないで終了する。S0 に遷移した後に、エフェクトが S0×E1 の処理を実行する。E2 の停止の場合は、S0 のままである。Rust がプロセスを保持したままの可能性がある。失敗は表示しない。テストなし
- E9: 仕様なし。現在の動作は、番号を進めて、同じ設定の起動を Rust に送り、S1 に遷移することである。Rust は、実行中の探索を停止して、同じプロセスをそのまま返す（P2×E16、P3×E16）。プロセスを終了させない。E5 で S2 に戻る。発生するのは、検討の拒否の通知のバーの「再起動」を押した場合である。テストなし
- E10: 発生しない。「起動を中止」は S1 だけで表示する
- E11: プロセスの情報を `null` にして、イベントの出力を `lastOutput` に設定して、S4 に遷移する
  - テスト: 「最後の起動のプロセスが終わったら exited になり、使えなくなる」（`lastOutput` は検査しない）
- E12: イベントの理由を `unresponsiveReason` に、出力を `lastOutput` に設定して、S5 に遷移する。プロセスの情報は残す。`isReady` は偽になる
  - テスト: 「unresponsive になり、使えなくなり、理由が残る」
- E13: 値を変更しない。発生するのは、Rust が `engine-answered` を2件以上発行した場合の、2件目以降である（P4×E21、P4×E22）。テストなし
- E15: `unresponsiveReason` を `unwritable` に、`lastOutput` を `null` に設定して、S5 に遷移する
  - テスト: 「呼び出し側が先に応答なしにしても、遅れて届く知らせの出力を受ける」（後から届いたイベントの出力だけを検査する。S5 に遷移することと、`unresponsiveReason` の値を検査するテストはない）

### S3（起動の失敗）

- E1: 発生するのは、E2 の停止の結果を待っている間だけである。設定が `lastTriedRuntimeRef` と異なる値の場合は、`initialize()` を呼び出して、S1 に遷移する。後で届く停止の結果は E14 になる。設定が同じ値の場合は、何も実行しない。E7 で S0 に遷移した後に、S0×E1 の処理を実行する。テストなし
- E2: `shutdown()` を呼び出す。結果が届くまで S3 のままである。`notReadyReason` は、`desiredRuntime` が `null` なので、すぐに `no-engine` になる
  - テスト: `notReadyReason.test.tsx` の「壊れたプリセットの選択を外したら、その瞬間から「選んでください」になる」（`notReadyReason` を検査する。`phase` は検査していない）
- E3: `initialize()` を呼び出して、S1 に遷移する
  - テスト: 「設定を直せば、失敗したままでも起動し直す」、`lifecycleStep.test.ts` の「%s は別の設定のときだけ起動する」
- E4: 何も実行しない。同じ設定のままでは、自動で起動し直さない
  - テスト: 「同じ値の設定が来ても、失敗したまま再トライしない」、「起動をやめたら、同じ設定では起動し直さずに止まる」（失敗の種類が `cancelled` の場合）
- E5、E6: 発生しない。S3 では、番号が `lastRequestRef` と同じ起動の結果を待っていない
- E7: E2 の停止の場合は、S0 に遷移する。E10 の停止の場合は、結果を反映しないで、S3 のままである
  - テスト: 「起動をやめたら、同じ設定では起動し直さずに止まる」（E10 の停止の場合を検査する。E2 の停止の結果で `phase` が `idle` になることを検査するテストはない）
- E8: E2 の停止の場合は、S0 に遷移する。E10 の停止の場合は、`console.error` に記録するだけで、S3 のままである。テストなし
- E9: 番号を進めて、同じ設定の起動を Rust に送り、S1 に遷移する。`state.error` は残らない
  - テスト: `reducer.test.ts` の「起動の失敗から起動し直すと、失敗の値が消える」、`engineFailureBridge.test.tsx` の「「もう一度起動」は起動し直す」（ボタンが `initialize` を呼び出すことだけを検査する。`EngineProvider` で、S3 から `initialize()` を呼び出すテストはない）
- E10: 発生しない。「起動を中止」は S1 だけで表示する
- E11、E12、E13: 発生しない。Rust は、失敗した起動の番号でイベントを発行しない。E10 で S3 に遷移した場合は、最後のリクエストが停止である

### S4（エンジンの終了）

- E1: S3×E1 と同じ動作である。テストなし
- E2: `shutdown()` を呼び出す。結果が届くまで S4 のままである
  - テスト: 「選択が外れたら止めて idle へ戻す」
- E3: `initialize()` を呼び出して、S1 に遷移する
  - テスト: 「別の設定になれば起動し直す」、`lifecycleStep.test.ts` の「%s は別の設定のときだけ起動する」
- E4: 何も実行しない。同じ設定のままでは、自動で起動し直さない
  - テスト: 「同じ設定のままでは自分で起動し直さない」
- E5、E6: 発生しない。S4 では、番号が `lastRequestRef` と同じ起動の結果を待っていない
- E7: S0 に遷移する。`lastOutput` は残らない
  - テスト: 「選択が外れたら止めて idle へ戻す」、「止めたら前のエンジンの出力を残さない」
- E8: S0 に遷移する（`shutdown()` の `finally`）。失敗は表示しない。テストなし
- E9: 番号を進めて、同じ設定の起動を Rust に送り、S1 に遷移する
  - テスト: 「再起動する（initialize）で起動し直せる」
- E10: 発生しない。「起動を中止」は S1 だけで表示する
- E11: 発生しない。Rust が1つの起動の番号で発行する `engine-exited` は、1件である
- E12、E13: 値を変更しない。E13 が発生するのは、S5 のプロセスが自分で終了して、`engine-exited` が `engine-answered` より先に届いた場合である（P4×E24）。テストなし

### S5（応答なし）

- E1: S2×E1 と同じ動作である。`phase` が `unresponsive` なので、`isReady` は偽のままである。テストなし
- E2: `shutdown()` を呼び出す。結果が届くまで S5 のままである。Rust は、`stop` に `bestmove` を返していないプロセスを、`quit` を送らないで終了させる（P4×E17）
  - テスト: `lifecycleStep.test.ts` の「設定が外れたら、未起動でなければ止める」（`lifecycleStepOf` が `shutdown` を返すことだけを検査する。`EngineProvider` で、S5 から停止するテストはない）
- E3: `restart()` を呼び出す。S2×E3 と同じ動作である
  - テスト: 「別の設定になれば落として起動し直す」、`lifecycleStep.test.ts` の「%s は別の設定なら再起動する」
- E4: 何も実行しない。同じ設定のままでは、自動で起動し直さない
  - テスト: 「同じ設定のままでは自分で起動し直さない」
- E5、E6: 発生しない。S5 では、番号が `lastRequestRef` と同じ起動の結果を待っていない
- E7: S2×E7 と同じ動作である
  - テスト: 「別の設定になれば落として起動し直す」（E3 の停止の場合を検査する。E2 の停止の場合のテストはない）
- E8: S2×E8 と同じ動作である。テストなし
- E9: 番号を進めて、同じ設定の起動を Rust に送り、S1 に遷移する。Rust は、`stop` に `bestmove` を返していないプロセスを、`quit` を送らないで終了させて、新しいプロセスを起動する（P4×E16）
  - テスト: `engineFailureBridge.test.tsx` の「%s の文と再起動のボタンを出し、段階を抜けたら引っ込める」（ボタンが `initialize` を呼び出すことだけを検査する。`EngineProvider` で、S5 から `initialize()` を呼び出すテストはない）
- E10: 発生しない。「起動を中止」は S1 だけで表示する
- E11: プロセスの情報を `null` にして、イベントの出力を `lastOutput` に設定して、S4 に遷移する
  - テスト: 「終了が届いたら exited へ移る」
- E12: `lastOutput` が `null` の場合だけ、イベントの出力を `lastOutput` に設定する。`unresponsiveReason` は変更しない
  - テスト: 「呼び出し側が先に応答なしにしても、遅れて届く知らせの出力を受ける」
- E13: `unresponsiveReason` と `lastOutput` を削除して、S2 に遷移する。プロセスの情報は残す。起動し直さない
  - テスト: 「遅れて答えが来たら起動済みへ戻り、起動し直さない」、`reducer.test.ts` の「応答なしから戻ると、理由と最後の出力が消え、プロセスの情報は残る」
- E15: 値を変更しない。テストなし

### S0、S1、S3、S4（`phase` が `ready` と `unresponsive` ではない状態）

- E15: 値を変更しない。発生するのは、エンジンの `phase` が `ready` ではなくなった後、`AnalysisProvider` がその変化を処理する前に、検討の開始または停止の失敗が届いた場合だけである。テストなし

## 状態（Rust）

| ID  | 名前                       | 条件式                               | 値を設定する箇所                                       |
| --- | -------------------------- | ------------------------------------ | ------------------------------------------------------ |
| P0  | プロセスなし               | `starting` と `held` が `None`       | `take_over`、起動の処理の失敗、`Registered` のドロップ |
| P1  | 起動の処理中               | `starting` が `Some`                 | `take_over`、`replace`                                 |
| P2  | 起動済み                   | `held` の `now` が `Now::Waiting`    | `finish`、`wait_for_next`                              |
| P3  | 起動済みで、セッションあり | `held` の `now` が `Now::Searching`  | `open_session`                                         |
| P4  | `stop` の応答なし          | `held` の `now` が `Now::Unanswered` | `Task` の `run`                                        |

- 状態は `Analysis` の `State` が保持する1つのエンジンの状態である。プールに待機しているプロセスのうち検討が使用を終了したプロセスと、対局が使用しているプロセスは含まない
- `starting` が `Some` の間は、`held` は `None` である。`is_starting` は、`starting` が `Some` であるかどうかと同じ値で、起動の完了を待つ処理（`wait_started`）が使用する
- エンジン（`ReadyEngine`）の所有者は1つである。P2 では、プール（`Engines`）が所有して、`Now::Waiting` は、エンジンを取得する値（`Standby`）だけを保持する。P3 と P4 では、探索のタスク（`Task`）が所有する。P1 では、起動の処理が所有する
- P2 には、プロセスが自分で終了した後の期間（E24 の後）と、書き込みが停滞した後の期間（E25 の後）を含む。`held` が残るためである。この期間のプロセスは、次の起動または停止が終了させる
- P3 には、停止を待っている期間を含む。`Analysis` の `stop` は、セッションの `is_open` を偽にして、`stop` を送り、`bestmove` を3秒（`STOP_RULE` の `grace`）まで待つ。`is_open` が偽の間は、途中経過と完了のイベントを発行しない。停止を待っている間に届いた E16、E17、E21、E22 は、`SearchTurn` の `turn` のロックを待つので、停止の完了の後に処理する
- `State` の `generation` は起動と終了の世代で、`take_over` と `replace` が進める。`latest` は、受け取り済みのリクエストの最大の番号である。`Held` は、プロセスごとに異なる番号（`process`）、最後に起動を依頼したリクエストの番号（`request`）、起動した設定（`spec`）、起動の結果（`outcome`）を保持する
- フロントエンドの状態との対応は、次のとおりである。S0 と S3 は P0 である。S1 は P1 である。S2 は P2 または P3 である。S4 は、終了したプロセスを保持している P2、または P0（対局が使用したプロセスの代わりを起動できなかった場合）である。S5 は、理由が `noAnswer` の場合は P4 で、理由が `unwritable` の場合は P2 または P4 である
- フロントエンドの状態と一致しない期間は4つある。リクエストを送ってから、結果が届くまでの間。対局がプロセスを使用した後の起動の処理中（S2 で P1）。画面を読み込み直した直後（S0 で P2）。停止の失敗の後（S0 で、Rust の状態は確認できない）

## イベント（Rust）

| ID  | 名前                 | 発生元                              |
| --- | -------------------- | ----------------------------------- |
| E16 | 起動のリクエスト     | `start_analysis_engine`             |
| E17 | 停止のリクエスト     | `shutdown_engine`                   |
| E18 | 番号が古いリクエスト | E16、E17（`is_superseded`）         |
| E19 | 起動の処理の成功     | `run_start`                         |
| E20 | 起動の処理の失敗     | `run_start`                         |
| E21 | 検討の開始           | `start_analysis`                    |
| E22 | 検討の中断           | `stop_analysis`                     |
| E23 | 探索の完了           | エンジンの `bestmove`               |
| E24 | プロセスの終了       | エンジン（`EngineEnd::Exited`）     |
| E25 | 書き込みの停滞       | `write_commands`（`WRITE_TIMEOUT`） |
| E26 | `stop` の上限の経過  | `STOP_RULE` の `grace`              |
| E27 | 遅れた `bestmove`    | エンジン（`LateAnswer`）            |
| E28 | 対局の準備           | `Engines` の `ready`                |

- E16、E17、E21、E22 は Tauri コマンドである。E16 と E17 は、番号が `latest` 以上の場合だけを指す。番号が `latest` より小さい場合は E18 である
- E19 と E20 は `run_start` の結果である。`run_start` は、E16 の起動（`finish_start`）と、E28 の後の起動（`replace`）の両方が呼び出す
- E21 と E22 の、セッションとフロントエンドの動作は `docs/state-transitions/analysis.md` に記載している。この表は、プロセスの状態が変わる動作だけを記載する
- E23 は、アプリが `stop` を送っていない探索に、エンジンが `bestmove` を返した場合である。`stop` を送った後の `bestmove` は、E22 の処理の中で受け取る。上限の後に返った場合は E27 である
- E24 は、アプリが終了させていないのに、プロセスが終了した場合である。アプリが終了させた場合（`EngineEnd::Requested`）は、イベントを発行しない
- E25 は、1行の書き込みが2秒（`WRITE_TIMEOUT`）の間完了しなかった場合である。プロセスは `EngineEnd::Stalled` の理由で、終了した状態になる
- E28 は、対局がエンジンを準備するために、待機しているプロセスを検索した場合である。対局が検討のプロセスを使用した場合は、`UsedByGame` で検討に伝える。使用する条件と、使用した後のプロセスの状態は `docs/state-transitions/engine-pool.md` に記載している

4種類のイベントを確認した結果は、次のとおりである。

- 条件が成立しなくなるイベント: E24 と E25 が該当する。P2 と P3 では、フロントエンドにイベントを発行する。P1 では、起動の処理の失敗（E20）になる
- 値を変更しない再初期化: P2 の E16 で、設定が同じ場合が該当する。プロセスを変更しないで、番号だけを更新する（`StartFrom::Same`）
- 処理の途中の利用者の操作: P1 の E16 と E17 が該当する。進行中の起動を取り消す
- 処理の失敗: E20 が該当する。E17 は失敗を返さない

## 遷移（Rust）

テストは、指定がない場合は `src-tauri/src/engine/search_turn.rs` の `tests` にある。他のファイルのテストは、ファイルの名前を記載している。`engines.rs` は `src-tauri/src/engine/engines.rs`、`usi.rs` は `src-tauri/src/engine/usi.rs` である。`a_start_without_an_engine_is_refused` を除いて、この節の項目に記載したテストは、テスト用のエンジンを起動する。

### 全部の状態

- E18: 何も実行しない。実行中の検討を停止しない。`start_analysis_engine` は、種類が `cancelled` の失敗を返す。`shutdown_engine` は成功を返す
  - テスト: `an_older_request_changes_nothing`（P2 で検査する）、`an_older_request_does_not_stop_the_analysis`（P3 で検査する）

### P0（プロセスなし）

- E16: `take_over` が、番号を `latest` に設定して、世代を進めて、`starting` を設定する。P1 に遷移して、`run_start` を実行する。値の検査（`validate_selection`）は `Engines` の `ready` が実行して、失敗した場合は、プロセスを起動しないで E20 になる
  - テスト: `the_engine_is_kept_for_the_same_settings_and_set_for_others`（最初の起動）
- E17: 番号を `latest` に設定して、世代を進める。プロセスがないので、他の値を変更しない。成功を返す。テストなし
- E19、E20: 発生しない。起動の処理は P1 だけで実行する
- E21: `StartRefusalReason::NoEngine` で拒否する
  - テスト: `a_start_without_an_engine_is_refused`、`a_failed_start_leaves_no_engine_and_the_next_one_works`、`a_replacement_that_fails_is_reported_as_the_end_of_the_engine`
- E22: 待たないで `Stopped` を返す。イベントを発行しない
  - テスト: `a_start_without_an_engine_is_refused`
- E23、E24、E25、E26、E27: 発生しない。保持しているプロセスがない
- E28: 検討のプロセスがないので、対局は、プールに待機している他のプロセスを使用するか、新しいプロセスを起動する。P0 のままである。テストなし

### P1（起動の処理中）

- E16: `take_over` が、進行中の起動の `CancellationToken` を取り消す。進行中の起動は `Cancelled` で返る。進行中の起動の処理が終了した後に（`start_order`）、新しい設定で `run_start` を実行する。P1 のままである。新しい設定の値の検査が失敗した場合も、進行中の起動を取り消して、P0 に遷移する
  - テスト: `a_start_in_progress_is_cancelled_by_every_newer_request`（`start` と `invalid` の場合）
- E17: `take_over` が、進行中の起動の `CancellationToken` を取り消して、`starting` を `None` にする。P0 に遷移する。進行中の起動は、`usiok` と `readyok` を待たないで、起動中のプロセスを終了させて、`Cancelled` で返る。待機しているプロセスに設定を送り直していた場合は、プロセスを終了させないで、送り直しが完了した後に待機させる
  - テスト: `a_start_in_progress_is_cancelled_by_every_newer_request`（`shutdown` の場合）、`engines.rs` の `a_cancelled_start_leaves_no_process`、`an_engine_waits_after_its_resend_was_cancelled`
- E19: `finish` が、`starting` を `None` に、`held` を起動したエンジンに設定して、P2 に遷移する。`watch_used` が対局による使用の監視を、`watch_end` がプロセスの終了の監視を開始する。`finish` の時点で世代が進んでいた場合は、起動したプロセスを終了させて、`Cancelled` を返す
  - テスト: `the_engine_is_kept_for_the_same_settings_and_set_for_others`、`an_older_request_changes_nothing`（起動したリクエストの番号）、`an_engine_that_a_game_uses_is_replaced`（E28 の後の起動の場合）。`finish` の時点で世代が進んでいた場合だけを検査するテストはない
- E20: P0 に遷移する。E16 の起動の場合は、失敗の種類を返して（`start_failure::describe`）、フロントエンドは S3 になる。E28 の後の起動の場合は、`EngineExited`（番号は、対局が使用したプロセスを起動したリクエストの番号、`last_output` は `None`）を発行して、フロントエンドは S4 になる。取り消しによる失敗（`Cancelled`）では、イベントを発行しない
  - テスト: `a_failed_start_leaves_no_engine_and_the_next_one_works`、`a_replacement_that_fails_is_reported_as_the_end_of_the_engine`
- E21: 起動の処理の完了を待つ（`turn_after_start`）。完了した後に、P2 の場合は P2×E21 の処理を実行して、P0 の場合は P0×E21 の処理を実行する
  - テスト: `an_analysis_waits_for_the_engine_that_is_starting`、`an_analysis_waits_for_a_start_that_is_registered_before_it`、`an_engine_that_a_game_uses_is_replaced`（E28 の後の起動の場合）
- E22: 待たないで `Stopped` を返す。イベントを発行しない。テストなし
- E23、E26、E27: 発生しない。起動の処理は、探索を開始しない
- E24: 起動中のプロセスが終了した場合は、起動の手順が失敗して、E20 と同じ動作になる。待機しているプロセスに設定を送り直している間に終了した場合は、新しいプロセスを起動して、P1 のままである
  - テスト: `a_replacement_that_fails_is_reported_as_the_end_of_the_engine`、`engines.rs` の `a_failure_during_the_book_check_ends_the_process`、`an_engine_that_fails_the_resend_is_replaced`、`usi.rs` の `preparing_fails_by_what_ended_it`
- E25: 起動の手順の書き込みが停滞した場合は、起動の手順が失敗して、E24 と同じ動作になる。テストなし
- E28: 起動の処理中のプロセスは待機していないので、対局は使用しない。P1 のままである。テストなし

### P2（起動済み）

- E16: 設定（`EngineSpec`）が保持しているプロセスの設定と同じで、プロセスが終了していない場合は、エンジンに何も送らないで、保存している起動の結果を返す（`StartFrom::Same`）。番号を `latest` と `Held` の `request` に設定する。評価関数と定跡のファイルのサイズと更新時刻は確認しない。他の場合は P1 に遷移して、`run_start` が、保持しているプロセスを `Engines` の `ready` に渡す。`ready` は、設定を送り直して使用できる場合は、同じプロセスを使用する。使用できない場合は、保持しているプロセスをプールに待機させて、待機している他のプロセスを使用するか、新しいプロセスを起動する。条件は `docs/state-transitions/engine-pool.md` に記載している
  - テスト: `the_engine_is_kept_for_the_same_settings_and_set_for_others`（設定が同じ場合、値が異なる場合、作業フォルダが異なる場合）、`an_engine_that_ends_is_reported_once_for_each_request_that_used_it`（プロセスが終了していた場合）。設定が同じで、評価関数または定跡のファイルを置き換えた場合のテストはない
- E17: `take_over` が `held` を `None` にして、P0 に遷移する。プロセスは、プールに待機させる（`put_idle`）。プロセスが終了している場合は、待機させない。`engine-exited` を発行しない
  - テスト: `an_idle_engine_that_ends_is_reported_and_one_we_end_is_not`
- E19、E20: 発生しない。起動の処理は P1 だけで実行する
- E21: セッションを開始して（`open_session`）、プールからエンジンを取得し（`take_back`）、`position` と `go infinite` を送る。P3 に遷移する。局面を SFEN として読み取れない場合は `StartRefusalReason::Refused` で、プロセスが終了している場合は `StartRefusalReason::Unreachable` で拒否して、P2 に遷移する。エンジンを取得する前に対局が使用していた場合は、`replace` で P1 に遷移して、P1×E21 の処理を実行する
  - テスト: `the_analysis_starts_and_stops_and_starts_again`、`a_position_that_cannot_be_sent_stops_what_ran_before`、`an_engine_that_ends_is_reported_once_for_each_request_that_used_it`
- E22: 停止する探索がないので、`Stopped` を返す
  - テスト: `the_analysis_starts_and_stops_and_starts_again`（同じセッションの2回目の停止）
- E23: 発生しない。`stop` を送っていない探索がない
- E24: `watch_end` が `EngineExited`（番号と、プロセスの直前の出力）を発行する。`held` が残るので、P2 のままである。同じプロセスを2つ以上のリクエストが使用した場合は、リクエストごとに1件を発行する
  - テスト: `an_idle_engine_that_ends_is_reported_and_one_we_end_is_not`
- E25、E26、E27: 発生しない。P2 のプロセスには、何も書き込まない。`stop` の応答を待っている探索もない
- E28: 使用する条件を満たす場合は、対局がプロセスを使用する。`replace` が、`held` を `None` にして、世代を進めて、P1 に遷移する。同じ設定のプロセスを、前の起動と同じ番号で起動する。フロントエンドにイベントを発行しない。条件を満たさない場合は、P2 のままである
  - テスト: `an_engine_that_a_game_uses_is_replaced`、`an_analyzing_engine_is_not_used_by_a_game_until_it_stops`、`engines.rs` の `only_a_game_uses_the_engine_that_waits_for_the_analysis`

### P3（起動済みで、セッションあり）

- E16: 先に、探索を停止する（`stop_analysis_in_turn`）。`bestmove` が返った場合は、P2×E16 の処理を実行する。3秒の間返らない場合は、E26 の後に、P4×E16 の処理を実行する
  - テスト: `the_engine_is_kept_for_the_same_settings_and_set_for_others`
- E17: 先に、探索を停止する。停止が失敗した場合も、処理を続行する。`bestmove` が返った場合は、P2×E17 の処理を実行する。3秒の間返らない場合は、E26 の後に、P4×E17 の処理を実行する
  - テスト: `a_silent_engine_is_killed_without_quit`（`bestmove` が返らない場合を検査する。`bestmove` が返る場合に、プロセスを待機させることを検査するテストはない）
- E19、E20: 発生しない。起動の処理は P1 だけで実行する
- E21: `stop` を送って、`bestmove` を待つ。その後に、新しい局面の `position` と `go infinite` を送って、新しいセッションを開始する。P3 のままである。`bestmove` が3秒の間返らない場合は、E26 の後に、P4×E21 の処理を実行する。局面が改行を含む場合は、実行中の探索を停止した後に拒否して、P2 に遷移する
  - テスト: `the_analysis_starts_and_stops_and_starts_again`、`a_position_that_cannot_be_sent_stops_what_ran_before`
- E22: `stop` を送る。`bestmove` が返ると、`Stopped` を返して、P2 に遷移する。完了のイベントを発行しない。指定したセッションが、実行中のセッションと異なる場合は、失敗を返して、値を変更しない
  - テスト: `the_analysis_starts_and_stops_and_starts_again`
- E23: P2 に遷移してから、完了のイベントを発行する。停止を待っている間の `bestmove` では、完了のイベントを発行しない
  - テスト: `an_analysis_the_engine_ends_is_complete_and_the_next_can_start`
- E24: `EngineExited`（番号と、プロセスの直前の出力）を発行する。完了のイベントを発行しない。P2 に遷移する。停止を待っている間に終了した場合は、停止の処理は `Stopped` を返す
  - テスト: `an_engine_that_ends_is_reported_once_for_each_request_that_used_it`、`an_idle_engine_that_ends_is_reported_and_one_we_end_is_not`（停止を待っている間の場合）
- E25: `watch_end` が、理由が `Unwritable` の `EngineUnresponsive` を発行する。P2 に遷移する。検討の開始が送った `position` または `go` の書き込みが停滞した場合は、`StartRefusalReason::Unreachable` で拒否する。`stop` の書き込みが停滞した場合は、停止の処理は `Stopped` を返す
  - テスト: `an_engine_that_stops_reading_is_unreachable`（検討の開始の書き込みの場合を検査する。`stop` の書き込みの場合のテストはない）
- E26: P4 に遷移する。停止の処理は `Unanswered` を返して、理由が `NoAnswer` の `EngineUnresponsive`（番号は `Held` の `request`）を発行する。探索のタスクは、遅れた `bestmove` を待つ
  - テスト: `an_unanswered_stop_refuses_the_next_start_until_the_answer`
- E27: 発生しない。上限の時間までに返った `bestmove` は、E22 の処理の中で受け取る
- E28: 探索のタスクがエンジンを所有しているので、対局は使用しない。P3 のままである
  - テスト: `an_analyzing_engine_is_not_used_by_a_game_until_it_stops`

### P4（`stop` の応答なし）

- E16: 停止の処理が、待たないで `Unanswered` を返して、`EngineUnresponsive` をもう1件発行する。`take_over` の後に、`recover` が、`quit` を送らないでプロセスを終了させる（`Ending::Kill`）。P1 に遷移して、新しいプロセスを起動する。発行した `EngineUnresponsive` と同じ件数の `EngineAnswered` を、終了させたプロセスの番号で発行する
  - テスト: `a_silent_engine_is_killed_without_quit`
- E17: E16 と同じ方法でプロセスを終了させて、P0 に遷移する。`quit` を送らないことを検査するテストは、P3×E17 と P4×E16 のテストだけである。テストなし
- E19、E20: 発生しない。起動の処理は P1 だけで実行する
- E21: 停止の処理が `Unanswered` を返すので、`StartRefusalReason::Unreachable` で拒否する。`position` と `go` を送らない。`EngineUnresponsive` をもう1件発行する
  - テスト: `an_unanswered_stop_refuses_the_next_start_until_the_answer`
- E22: 待たないで `Unanswered` を返す。`stop` を送り直さない。`EngineUnresponsive` をもう1件発行する
  - テスト: `an_unanswered_stop_refuses_the_next_start_until_the_answer`
- E23: 発生しない。`stop` を送った後の `bestmove` は E27 である
- E24: 遅れた `bestmove` の待機（`LateAnswer` の `wait`）が、プロセスの終了でも完了するので、P2 に遷移して、`EngineAnswered` を発行する。`watch_end` が `EngineExited` を発行する。2つのイベントの順序は決まっていない。テストなし
- E25、E26: 発生しない。P4 では、保持しているプロセスにコマンドを送らない
- E27: P2 に遷移する。発行した `EngineUnresponsive` と同じ件数の `EngineAnswered`（番号は `Held` の `request`）を発行する。完了のイベントを発行しない
  - テスト: `an_unanswered_stop_refuses_the_next_start_until_the_answer`
- E28: 探索のタスクがエンジンを所有しているので、対局は使用しない。P4 のままである。テストなし

## 1つのプロセスの USI の状態

1つのプロセスとの USI の通信は、ライブラリ `oxshogi-usi` の状態機械 `UsiMachine` が判定する。`src-tauri/Cargo.toml` が指定するバージョンは `=0.3.0` である。状態機械のコードは、このリポジトリにない。状態と入力の組み合わせごとの動作は、この文書には記載しない。ライブラリのコードのコメントは、組み合わせの表が、ライブラリのリポジトリの `docs/state-transitions/usi-machine.md` にあると記載している。公開されているパッケージにはこのファイルが含まれていないので、内容は確認していない。次の記号は、この文書と `docs/state-transitions/analysis.md` が使用しているので、名前との対応だけを記載する。

| 記号 | 名前                              | ライブラリの状態             |
| ---- | --------------------------------- | ---------------------------- |
| Q0   | 名前の問い合わせの前              | `Unready`（名前の収集中）    |
| Q1   | 準備の前                          | `Unready`（名前の収集の後）  |
| Q2   | 待機                              | `Idle`                       |
| Q2c  | 値の確認中                        | `Checking`                   |
| Q3   | 探索中                            | `Searching`（`ponder` が偽） |
| Q3p  | 先読み中                          | `Searching`（`ponder` が真） |
| Q4   | `stop` の `bestmove` を待っている | `Stopping`                   |
| Q5   | 終了                              | `Closed`                     |

- L1 から L9 は、エンジンが返した行と、出力の終了である。L1 は `id`、L2 は `option`、L3 は `usiok`、L4 は `readyok`、L5 は `info`、L6 は `checkmate`、L7 は `bestmove`、L8 は出力の終了、L9 は構文解析できない行である。このリポジトリでは、読み取りのタスク（`usi.rs` の `read_output`）がアクターに送る
- W1 は書き込みの停滞である。書き込みのタスク（`usi.rs` の `write_commands`）がアクターに送る
- R1 から R11 は、アプリのリクエストである。R1 から R9 は `Usi` の関数が送る。R1 は名前の問い合わせ（`identify`）、R2 は準備（`prepare`）、R3 は値の確認（`check_value`）、R4 は新しい対局（`new_game`）、R5 は探索（`search`）、R6 は `ponderhit`、R7 は探索の停止（`stop`）、R9 は終局（`game_over`）である。R8 は探索の破棄で、このリポジトリは使用しない。探索のタスクを破棄した場合は、プロセスを強制終了するためである。R10 は `quit`（`Ending::Quit`）、R11 は強制終了（`Ending::Kill`）で、`Killer` の `end` が依頼する
- Q5 の理由は `EngineEnd` の3つの値である。`Requested` はアプリが終了させた場合、`Exited` はプロセスが自分で終了した場合、`Stalled` は書き込みが停滞した場合である
- Rust の表の状態との対応は、次のとおりである。P2 は Q2 である。P3 は、`stop` を送る前は Q3 で、送った後は Q4 である。P4 は Q4 である。E24 と E25 の後の P2 は Q5 である
- 判断した時点の調査では、状態機械は時計と入出力を保持しない。アクターが状態機械を保持して、入力を届いた順に渡して、状態機械が返した `Effect` を、返した順に実行する
- 応答を待つ時間の上限は、`Usi` の関数が保持する。状態機械は保持しない。Q4 は、待っている呼び出し側が待つことを中止しても、Q4 のままである。検査するテストは `usi.rs` の `a_late_answer_holds_back_the_next_search` である
- 判断した時点の調査では、状態と入力の全部の組み合わせを、ライブラリのテスト（`#[test]` が35件）が検査する。1つのテストが、8つの状態を全部作成して、1つの入力を渡して、返した `Effect` と、遷移した状態を、状態ごとに照合する。このリポジトリのテストは、同じ動作を、テスト用のエンジンのプロセスで実行する
- 判断した時点の調査では、名前の問い合わせは、準備と独立して進行する（ライブラリの `Naming`）。`id` と `option` の行は、名前の問い合わせが完了するまでの間、どの状態でも収集する。このリポジトリは、名前の問い合わせが完了した後に、準備を開始する（`engines.rs` の `start`）
- 探索の停止（R7）の結果に、「停止する探索がない」という値はない。`StopAnswer` の値は、`Answered`、`Unanswered`、`Unreachable` の3つである。停止する前に探索が完了していた場合は `Answered` になる。検査するテストは `usi.rs` の `a_search_ends_with_its_last_line` である
- Q5 でリクエストを拒否する文は、理由ごとに別の文である。文はライブラリが定義して、`usi.rs` の `engine_error` が `EngineError` に変換する。検査するテストは、`usi.rs` の `a_search_cut_by_the_kill_is_not_an_exit`（`Requested`）、`an_engine_that_ends_on_stop_cannot_be_reached`（`Exited`）、`a_stalled_write_closes_the_engine_before_it_returns`（`Stalled`）である
- 前の探索の行を、次の探索が受け取ることは、Q4 が防止する。Q4 の間は、次の探索を拒否する。`Usi` の `search` は、前の探索の終了を10秒（`PREVIOUS_SEARCH_LIMIT`）まで待ってから、探索を依頼する。検査するテストは `usi.rs` の `a_late_answer_holds_back_the_next_search` である
- エンジンが返した行のうち、1行の上限（`src-tauri/src/engine/process.rs` の `MAX_LINE`。1024 × 1024 バイト）を超えた行は、上限で切断する。切断した行は、状態機械に渡さない。`option` の行と `checkmate` の行は、切断した行でも、状態機械に渡す（`is_passed_on`）。検査するテストは、`usi.rs` の `a_cut_info_line_is_dropped_and_a_cut_checkmate_line_is_kept` と、`process.rs` の `a_long_line_is_cut_and_the_rest_does_not_reach_the_next` である。切断した `option` の行を検査するテストはない。判断した時点の調査では、エンジンのオプションの定義の数の上限は512（ライブラリの `MAX_OPTIONS`）で、量の上限は 1024 × 1024 バイト（ライブラリの `MAX_DECLARED_BYTES`）である

## アクターと所有者

- アクター（`usi.rs` の `Actor`）は、タスク1つである。状態機械、チケットごとの結果の送信先、子プロセス（`Process`）、探索の行の送信先、書き込みのキューの送信側を保持する。入力は、1つのチャネルで届く。入力（`Input`）は、アクターが実行する処理である。リクエスト、読み取りの行、出力の終了、書き込みの停滞が、同じチャネルを使用する。入力の処理（`Actor` の `step`）は同期で、`await` を実行しない
- プロセスを終了させる依頼だけは、別の経路（`Process` の `ending`）で届く。アクターは、入力より先に処理する
- 所有者は `Usi` で、複製できない。`ReadyEngine` が `Usi` を保持する。`Usi` をドロップすると、プロセスを強制終了する
- プロセスを所有しない値は4つである。終了だけを実行する `Killer`、直前の出力を読み取る `Diagnostics`、終了を待つ `EndWatch`、遅れた `bestmove` を待つ `LateAnswer`。この4つを保持していても、アクターは継続しない。読み取りのタスクと書き込みのタスクは、アクターへの送信側を弱い参照で保持する

アクターの動作のうち、状態機械の入力に対応しない動作は、次の7つである。

1. `Usi` をドロップした場合は、アクターが終了して、`Process` のドロップが強制終了を依頼する。`LateAnswer` と `EndWatch` を保持している場合も同じで、`EndWatch` は `Requested` の理由で返る。検査するテストは `usi.rs` の `dropping_the_owner_ends_the_process_in_every_state` である
2. プロセスの終了を待つのは、依頼した側である（`Killer` の `end`）。待っている間も、アクターは次のリクエストを処理して、終了した状態の拒否を返す。待つことを中止しても、終了の依頼は取り消されない。検査するテストは `process.rs` の `a_stuck_write_does_not_delay_the_kill` である。待つことを中止する場合のテストはない
3. 書き込みが停滞した場合は、書き込みのタスクが、状態機械に停滞を記録した後に、書き込みの失敗を通知する。停滞の結果を受け取った呼び出し側の、次のリクエストは、終了した状態の拒否になる。検査するテストは `usi.rs` の `a_stalled_write_closes_the_engine_before_it_returns` である
4. 強制終了の依頼と出力の終了が重なった場合は、強制終了の依頼を先に処理する。順序が逆になると、エンジンが自分で終了したと判定するためである。検査するテストは `usi.rs` の `a_search_cut_by_the_kill_is_not_an_exit` である
5. `usiok` を受信していないプロセスには、`Ending::Quit` を依頼した場合も、`quit` を送らないで強制終了する。検査するテストは `usi.rs` の `quit_goes_only_to_an_engine_that_said_usiok` である
6. 出力の終了と書き込みの停滞が重なった場合は、先に届いた入力で終了して、理由を変更しない。このリポジトリにテストはない
7. 出力の終了は、読み取りのタスクが、全部の行を送った後に送る。検査するテストは `search_turn.rs` の `an_engine_that_ends_is_reported_once_for_each_request_that_used_it`（終了する直前の行が、直前の出力に含まれること）である。`bestmove` を返した直後に終了するエンジンのテストはない

## 書き込み、プロセスの終了、出力の終了の検出

- エンジンへの書き込みは、1つのキューで処理する（`usi.rs` の `write_commands`）。アクターがキューに追加した順序が、エンジンに届く順序になる。1行の書き込みの上限（`WRITE_TIMEOUT`）も、この1か所で指定する。上限を超えた場合は、その後の書き込みを拒否する
- プロセスを終了させる方法は2つある（`process.rs` の `Ending`）。`Ending::Quit` は、`quit` を送って、プロセスの終了を300ミリ秒（`QUIT_GRACE`）まで待ってから、強制終了する。`Ending::Kill` は、`quit` を送らないで、強制終了する。`Ending::Kill` を依頼した後は、`Ending::Quit` に戻らない。検査するテストは、`process.rs` の `every_way_of_ending_leaves_no_process` と `a_process_that_exits_on_its_own_is_not_waited_for`、`usi.rs` の `quit_goes_only_to_an_engine_that_said_usiok` である
- 強制終了では、unix の場合は、プロセスを独立したプロセスグループで起動して（`process_group`）、プロセスグループにシグナルを送る（`signal_group`）。スクリプトから起動したエンジン（子プロセスの子）も終了する。子プロセスが自分で終了した場合は、プロセスグループにシグナルを送らない。この場合と、unix 以外では、子プロセスの子は、標準入力の終了だけで停止する。検査するテストは `process.rs` の `every_way_of_ending_leaves_no_process` である。子プロセスが自分で終了した場合に、子プロセスの子が停止することを検査するテストはない
- 起動した全部のプロセスは、`Processes` が記録する。アプリの終了では、`src-tauri/src/lib.rs` の `shut_down_engines` が、対局を閉じた後に、`Processes` の `end_all` を呼び出す。`end_all` は、以後の起動を拒否して、記録しているプロセスを `Ending::Quit` で終了させる。OS が起動の処理をしているプロセスは、起動の完了を待ってから、`Ending::Kill` で終了させる。検査するテストは、`process.rs` の `nothing_starts_after_every_process_was_ended`、`ending_every_process_waits_for_the_ones_the_os_is_starting`、`several_processes_end_together` である
- 起動を取り消した場合と、起動が `SPAWN_TIMEOUT` を超えた場合は、呼び出し側に失敗を返す。OS の処理が後で完了した場合は、起動したプロセスを終了させる。検査するテストは `process.rs` の `a_start_that_is_given_up_leaves_no_process` である
- エンジンの出力の終了は、読み取りのタスク（`read_output`）が検出する。標準出力の終了と、読み取りの失敗の、どちらの場合も、同じ入力をアクターに送る。プロセスが動作していても、標準出力が終了した場合は、終了した状態になる。検査するテストは `process.rs` の `the_output_ends_when_stdout_closes_while_the_process_runs` である

## 待ち時間の上限

| 定数                    | 値        | 待つ対象                               |
| ----------------------- | --------- | -------------------------------------- |
| `SPAWN_TIMEOUT`         | 10秒      | プロセスの起動                         |
| `USI_OK_TIMEOUT`        | 30秒      | `usi` に返す `usiok`                   |
| `READY_TIMEOUT`         | 120秒     | `isready` に返す `readyok`（対局）     |
| `BOOK_PATH_CHECK_LIMIT` | 5秒       | 定跡のパスの値の確認に返す `usiok`     |
| `FILE_CHECK_TIMEOUT`    | 2秒       | 評価関数と定跡のファイルの情報の取得   |
| `WRITE_TIMEOUT`         | 2秒       | 1行の書き込み                          |
| `PREVIOUS_SEARCH_LIMIT` | 10秒      | 前の探索の終了                         |
| `STOP_RULE` の `grace`  | 3秒       | 検討の `stop` に返す `bestmove`        |
| `QUIT_GRACE`            | 300ミリ秒 | `quit` の後のプロセスの終了            |
| `KILL_TIMEOUT`          | 2秒       | 強制終了の後のプロセスの終了           |
| `SETTLE_OUTPUT`         | 200ミリ秒 | 標準エラー出力の読み取りの完了         |
| `CLOSE_TIMEOUT`         | 4秒       | アプリの終了で、全部の対局を閉じる処理 |
| `SWEEP_TIMEOUT`         | 4秒       | アプリの終了で、`end_all` の完了       |
| `SLOW_START_MS`         | 30秒      | 「起動を中止」の表示（フロントエンド） |

- 検討のエンジンの起動では、`readyok` を待つ時間に上限がない（`src-tauri/src/engine/analysis.rs` の `run_start` が、`ready` に期限を渡さない）。`readyok` を返さないエンジンでは、P1 と S1 が継続する。上限を指定しない理由は、初回の読み込みに長い時間がかかるエンジン（ディープラーニングのエンジン）を、起動の失敗にしないためである。利用者は「起動を中止」（S1×E10）で中止できる。対局のエンジンの起動では、全体の期限（`START_TIMEOUT`）と `READY_TIMEOUT` を指定する
- `SETTLE_OUTPUT` は、終了したプロセスの直前の出力を取得する前に（`final_output`）、標準エラー出力の読み取りの完了を待つ時間である
- 上限の間の大小の関係は、`src-tauri/tests/engine_timeouts.rs` が検査する
- 対局の上限は `docs/state-transitions/game-session.md` に、詰み探索の上限は `docs/state-transitions/mate-search.md` に、プロセスの待機の上限は `docs/state-transitions/engine-pool.md` に記載している

## テスト用のエンジンを使用するテスト

- この表の範囲のファイルにある、Unix だけで実行する非同期のテストは、76件である。`process.rs` の `tests` が15件、`usi.rs` の `tests` が17件、`engines.rs` の `tests` が15件、`src-tauri/src/engine/search.rs` の `with_engine` が6件、`search_turn.rs` の `tests` が23件である。Windows だけで実行するテストは、`process.rs` と `engines.rs` の `on_windows` に1件ずつある。`#[ignore]` を指定したテストはない
- フロントエンドのテストは、Tauri コマンドとイベントを、テスト用の関数に置き換えている。フロントエンドと Rust の両方を実行するテストと、実際のエンジンを使用するテストはない

次の8件は、1つのプロセスとの通信の実装を変更した場合に、動作が変わらないことを確認するテストである。T1 から T6 は `src-tauri/src/engine/game/session.rs` の `tests` に、T9 と T10 は `usi.rs` の `tests` にある。

- T1: 対局で、エンジンの手番に返った `bestmove` が指し手になる。`an_engine_moves_and_waits_for_the_ruling`
- T2: 予想と異なる指し手が指された場合に、先読みを停止して、停止した探索の `bestmove` を指し手にしない。`an_unexpected_move_stops_the_pondering_first`
- T3: 予想した指し手が指された場合に、`ponderhit` を送って、その探索の `bestmove` を指し手にする。`an_expected_move_sends_ponderhit`
- T4: `stop` に `bestmove` を返さないエンジンに、`gameover` を送らない。`only_the_engine_that_ignores_stop_is_ended`
- T5: 探索中に終了したエンジンで、対局が終局する。`an_engine_that_ends_loses`
- T6: 終局した場合に、探索していないエンジンに `gameover` を送る。`the_next_game_uses_the_engine_of_the_closed_game`
- T9: `usiok` の前に `id name` を返さないエンジンを拒否する。`a_program_that_is_not_an_engine_fails_with_its_reason`
- T10: 所有者（`Usi`）をドロップすると、プロセスが終了する。待機中、`stop` の応答がない場合、`readyok` を待っている間の3つを検査する。`dropping_the_owner_ends_the_process_in_every_state`

T7 と T8 の記号は使用していない。T4 のテストは、対局の `STOP_GRACE`（5秒）を実際に待つ。T1 から T6 の対局の動作は `docs/state-transitions/game-session.md` に記載している。

## 不変条件

1 から 5 は1つのプロセスとの通信の条件で、6 から 13 は起動と終了の条件である。判断した時点の調査では、1 から 5 のうち状態機械が保証する部分は、ライブラリのテストが検査する。

1. エンジンに書き込む行の順序は、状態機械が返した順序と同じである。アクターは、状態機械を進めた処理と同じ処理の中で、書き込みをキューに追加して、間に `await` を実行しない（`Actor` の `step`）。エンジンが受け取った行の順序を検査するテストは、`the_analysis_starts_and_stops_and_starts_again` と、`usi.rs` の `each_procedure_writes_its_own_lines` である
2. 1つのプロセスで実行する探索は1つ以下である。`bestmove` と、詰み探索の `checkmate` は、実行中の探索、または停止を待っている探索だけに対応する。検査するテストは `usi.rs` の `a_late_answer_holds_back_the_next_search` である
3. 探索中と、停止を待っている間（Q3、Q3p、Q4）は、`setoption`、`isready`、`usi`、`usinewgame`、`position`、`go`、`gameover` を書き込まない。`position` と `go` を検査するテストは、`an_unanswered_stop_refuses_the_next_start_until_the_answer` である。`gameover` を検査するテストは、`usi.rs` の `each_procedure_writes_its_own_lines` と T4 である
4. 待っている手順は、必ず結果を受け取る。結果は、行、出力の終了、書き込みの停滞、強制終了のどれかで届く。検査するテストは、`usi.rs` の `an_engine_that_ends_on_stop_cannot_be_reached`（出力の終了）、`a_stalled_write_closes_the_engine_before_it_returns`（書き込みの停滞）、`preparing_fails_by_what_ended_it`（出力の終了と強制終了）である
5. 終了した状態（Q5）から、他の状態に遷移しない。終了の理由は、`Requested` を他の理由より優先する。検査するテストは `usi.rs` の `a_search_cut_by_the_kill_is_not_an_exit` である
6. S2 の場合は、`activeRuntime` が、Rust が保持しているプロセスを起動した設定と一致する。番号が古い起動の結果は反映しない（E14）。`activeRuntime` は、起動を開始した時点の設定のコピーである。検査するテストは「起動した設定は、渡された設定の写しを持つ」と「起動中に設定が変わったら、その設定で起動し直す」である
7. フロントエンドが、停止の成功（E7）で S0 に遷移した場合は、Rust は P0 である。Rust の側を検査するテストは、`an_idle_engine_that_ends_is_reported_and_one_we_end_is_not` である。停止の失敗（E8）で S0 に遷移した場合は、この条件を満たさない可能性がある。マウントの直後の S0 では、Rust が P2 の場合がある
8. S3 から復帰する操作が、常にある。操作は、設定の変更（E3）、「もう一度起動」（E9）、プリセットの選択の解除（E2）である。「もう一度起動」を表示しない失敗の種類は `invalidValue` の1つで、この場合は E3 で復帰する。検査するテストは「設定を直せば、失敗したままでも起動し直す」と、`engineFailureBridge.test.tsx` の「「もう一度起動」を出さない種類は、設定を直せば自動で起動し直すと言う」である
9. S1 から復帰する操作が、常にある。検討のエンジンの起動では `readyok` を待つ時間に上限がないが、30秒の後に「起動を中止」（E10）を表示する。検査するテストは「起動をやめたら、同じ設定では起動し直さずに止まる」、`src/entities/engine/model/__tests__/useSlowStart.test.tsx` の「越えたら立ち、起動の段階を抜けたら倒れる」、`engineFailureBridge.test.tsx` の「起動中が長引いたら、止めるボタンを持つ帯を出す」である
10. S3、S4、S5 では、同じ設定のままでは、自動で起動し直さない（E4）。検査するテストは「同じ値の設定が来ても、失敗したまま再トライしない」と、2件ある「同じ設定のままでは自分で起動し直さない」である
11. Rust は、受け取り済みの番号より古い番号のリクエストで、値を変更しない（E18）。`held` を設定するのは、起動の処理の世代が最新の場合だけである（`finish`）。検査するテストは `an_older_request_changes_nothing`、`an_older_request_does_not_stop_the_analysis`、`a_start_in_progress_is_cancelled_by_every_newer_request` である
12. P4 の間は、保持しているプロセスに `position` と `go` を送らない。検査するテストは `an_unanswered_stop_refuses_the_next_start_until_the_answer` である
13. 検討が使用を終了したプロセスについて、`engine-exited` を発行しない。検査するテストは `an_idle_engine_that_ends_is_reported_and_one_we_end_is_not` と `an_engine_that_a_game_uses_is_replaced` である

## 設計の判断

- 停止は、進行中の起動の完了を待たない（S1×E2、P1×E17）。待つ実装にすると、`readyok` を返さないエンジンを選択した場合に、停止も完了しなくなるためである。停止の結果を待っている間に、次の起動を開始していた場合は、停止の結果で S0 に遷移しない（E14）。遷移すると、`lifecycleStepOf` が、同じ設定でもう1回起動するためである
- 起動中に別の設定に変更された場合は、進行中の起動の結果を待たないで、新しい設定で起動する（S1×E3）。進行中の起動を、新しい設定の起動として使用する処理はない。使用すると、前の設定の起動の結果を、新しい設定の結果として `activeRuntime` に設定するためである
- 「起動を中止」では、S0 ではなく、S3（失敗の種類は `cancelled`）に遷移する（S1×E10）。S0 に遷移すると、設定が選択されたままなので、エフェクトが同じ設定で起動し直すためである
- S3 と S4 で、同じ設定のままでは自動で起動し直さない理由と、2つの設定が同じかどうかの判定は、`docs/spec/features/engine-standardization.md` の「起動」と「エンジンの終了」に記載している
- `stop` に `bestmove` を返さないエンジン（P4）を、アプリが自動で終了させない理由は、`docs/spec/features/engine-standardization.md` の「設計の判断」に記載している
- リクエストの番号は Rust にも渡す。Tauri コマンドは別々のタスクで実行されるので、フロントエンドが呼び出した順序と、Rust が処理する順序が逆になる場合があるためである。Rust は、受け取り済みの番号より古いリクエストを、何も実行しないで拒否する（E18）。フロントエンドが結果を破棄する古い起動が、新しいリクエストの処理を取り消すことを防止する
- リクエストの番号は、現在の時刻を下限にする（`nextRequestNumber`）。Rust の `latest` は、アプリのプロセスが動作している間は残る。画面を読み込み直した後に、フロントエンドが番号を1から数え直すと、Rust が全部のリクエストを E18 として拒否するためである。検査するテストは「番号は時刻を下限にしていて、0 から数え直さない」である
- 同じ設定の起動のリクエストには、保持しているプロセスをそのまま返す（P2×E16 の `StartFrom::Same`）。ワークスペースを切り替えて画面を読み込み直すと、フロントエンドは S0 から同じ設定で起動する。この場合に、評価関数と定跡の読み込みを繰り返さないためである
- 検討が使用を終了したプロセスは、終了させないで、プールに待機させる（`put_idle`）。別の設定の起動（E16）と停止（E17）のどちらも、前のプロセスを待機させる。起動し直す必要がないオプションの値（例: `Threads`）だけが異なる設定に変更する場合は、同じプロセスに設定を送り直すので、プロセスを起動し直さない。`stop` に `bestmove` を返していないプロセス（P4）は、待機させないで終了させる
- 対局がプロセスを使用した場合（P2×E28）は、フロントエンドにイベントを発行しないで、S2 のままにする。代わりの起動の処理中に届いた検討の開始は、起動の完了を待つ（P1×E21）。起動し直せなかった場合だけ、`engine-exited` を発行する
- `shutdown_engine` は、プロセスの使用を終了する前に、探索を停止する（P3×E17）。エンジンが `stop` に `bestmove` を返さない場合も、使用を終了する処理を続行する
- 「もう一度起動」を表示する失敗の種類は、`ENGINE_START_FAILURE_NOTICES` だけで定義する。この表には、種類の一覧を記載しない
- Q5 でリクエストを拒否する文を、終了の理由ごとに別の文にする。利用者に表示する説明と、次の操作が異なるためである
- 書き込みの上限を、書き込みのキューの1か所で指定する。上限を超えた書き込みは、中止しないで継続する。中止すると、行の一部だけがパイプに残るためである（`write_commands`）
- T4 のテストは5秒を待つが、`#[ignore]` を指定しない。1つのプロセスとの通信の実装を変更した場合に、動作が変わらないことを確認するテストなので、毎回実行するためである
- 読み取れない行のログは、`SKIPPED_LINE_LOG_INTERVAL` の間隔で、件数をまとめて出力する。読み取れない `info` を連続して返すエンジンで、1行ごとに出力すると、ログのファイルの容量の上限に短い時間で到達して、前の記録がなくなるためである
- 評価関数と定跡のファイルの確認は、プロセスの起動の前に、上限の時間（`FILE_CHECK_TIMEOUT`）を指定して実行する。起動の後に実行すると、応答しないボリュームで、起動したプロセスが、取り消しの処理を待つ間に残るためである
- 取り消された起動が、書き込みの失敗などの別の理由で失敗した場合も、取り消しとして返す。利用者が別の設定に変更した後に、前の設定の起動の失敗を表示しないためである
- OS が起動の処理をしているプロセスの数を、`process.rs` の `Records` の `starting` で数える。`end_all` は、以後の起動を拒否する値（`closing`）を設定してから、この数が0になるまで待つ。待たない場合は、記録する前のプロセスを検出できないで、アプリの終了の後にプロセスが残るためである。OS の処理が完了しない場合に、アプリの終了が停止することは、`SWEEP_TIMEOUT` が防止する
- 応答の送信側は、状態機械にリクエストを渡す処理（`Actor` の `step`）の中で登録する。`step` の後で登録すると、同じ `step` で返る応答を受け取れないためである

## 次に実施する作業

### テストを作成する

フロントエンドのテストを作成するファイルは `src/entities/engine/model/__tests__/provider.test.tsx` である。reducer だけで検査できるテストは `src/entities/engine/model/__tests__/reducer.test.ts` に作成する。Rust のテストを作成するファイルは、`src-tauri/src/engine/search_turn.rs` である。

「テストなし」の組み合わせのテストは、次の13件である。

- S1×E7: 「S1×E7: 起動中にプリセットの選択を解除すると、停止の結果で未起動になる」
- S2×E1、S3×E1、S4×E1、S5×E1（同じ値の設定が届く場合）: 「S2×E1: 停止の結果を待っている間に同じ設定を選択し直すと、停止の後に起動する」
- S2×E1、S3×E1、S4×E1、S5×E1（別の値の設定が届く場合）: 「S2×E1: 停止の結果を待っている間に別の設定を選択すると、新しい設定で起動する」
- S1×E8、S2×E8、S3×E8、S4×E8、S5×E8（E2 の停止が失敗する場合）: 「S2×E8: プリセットの選択を解除した停止が失敗しても、未起動になる」
- S2×E8、S5×E8（E3 の停止が失敗する場合）: 「S2×E8: 再起動の停止が失敗した場合は、未起動になった後に、新しい設定で起動する」
- S3×E8（E10 の停止が失敗する場合）: 「S3×E8: 起動を中止した停止が失敗しても、起動の失敗のままである」
- S1×E12、S1×E13、S2×E13、S4×E12、S4×E13、S5×E15、S0×E15、S1×E15、S3×E15、S4×E15（`reducer.test.ts`）: 「S1×E12: 遷移しない状態で届いた応答なしと遅れた応答は、状態を変更しない」
- P0×E17: 「p0_e17_a_shutdown_without_an_engine_only_records_the_request」
- P0×E28、P1×E28、P4×E28: 「p0_e28_a_game_does_not_use_the_engine_while_absent_starting_or_unanswered」
- P1×E22: 「p1_e22_a_stop_while_starting_answers_stopped_at_once」
- P1×E25: 「p1_e25_a_start_whose_write_stalls_fails_and_leaves_nothing」
- P4×E17: 「p4_e17_shutting_down_an_unanswered_engine_kills_it_without_quit」
- P4×E24: 「p4_e24_an_unanswered_engine_that_exits_is_reported_as_exited」。`EngineAnswered` の期待する動作は、「決定する」の P4×E24 を決定した後に追加する

S0×E9、S1×E9、S2×E9 のテストは、「決定する」の S0×E9、S1×E9、S2×E9 を決定した後に作成する。一部の分岐のうち、次の3つのテストは作成しない。P1×E19 の、`finish` の時点で世代が進んでいた場合は、起動の完了と次のリクエストが重なった場合だけ発生して、テストで順序を指定できないためである。P2×E16 の、同じ設定でファイルを置き換えた場合のテストは、「決定する」の P2×E16 を決定した後に作成するためである。P3×E25 の、`stop` の書き込みが停滞した場合は、テスト用のエンジンで発生させられないためである。`stop` の行は5バイトで、書き込みが停滞するのは、パイプのバッファに空きがない場合だけである。テスト用のエンジンで、バッファを空きがない状態にする書き込みは、その書き込みが先に停滞する。

一部の分岐にテストがない組み合わせのテストは、次の8件である。

- S1×E1（同じ値の設定が届く場合）: 「S1×E1: 起動中に停止の結果を待っている間に同じ設定を選択し直すと、停止の後に起動する」
- S2×E7（E2 の停止の場合）: 「S2×E7: 起動済みでプリセットの選択を解除すると、停止の結果で未起動になる」
- S3×E2、S3×E7（E2 の停止の場合）: 「S3×E7: 起動の失敗でプリセットの選択を解除すると、停止の結果で未起動になる」
- S2×E15: 「S2×E15: 起動済みで reportUnreachable を呼び出すと、応答なしになって、理由が unwritable になる」
- S5×E2、S5×E7（E2 の停止の場合）: 「S5×E2: 応答なしでプリセットの選択を解除すると、停止を送って、未起動になる」
- S3×E9、S5×E9: 「S3×E9: 起動の失敗と応答なしで initialize を呼び出すと、同じ設定の起動を送る」
- E14（番号が古い停止の失敗、番号が古い `engine-answered`）: 「E14: 番号が古い停止の失敗と、番号が古い遅れた応答のイベントを破棄する」
- P3×E17（`bestmove` が返る場合）: 「p3_e17_an_engine_shut_down_during_a_search_waits_after_its_bestmove」

### 決定する

- S0×E9、S1×E9、S2×E9: 検討の拒否の通知のバーの「再起動」を押した場合の動作を決定する。`docs/spec/screens/analysis-pane.md` の「エラーの表示」は、このボタンを表示することだけを記載している。`docs/spec/features/engine-standardization.md` の「画面の文言」は、「再起動」を、エンジンを終了させて起動し直す操作と記載している。現在の動作は、S2 ではプロセスを終了させないで、同じプロセスで検討を開始し直すことである。S1 では進行中の起動を取り消して、起動し直す。S0 では何も実行しない。推奨する選択肢は、S2 では保持しているプロセスを終了させてから、新しいプロセスを起動することと、S0 と S1 ではこのボタンを表示しないことである。理由は、同じプロセスのままでは、拒否の原因がプロセスの状態にある場合に、解決しないためである。現在の `shutdown_engine` はプロセスをプールに待機させて、次の起動が同じプロセスを使用するので、フロントエンドの変更だけでは実現できない
- P4×E24: `stop` に `bestmove` を返していないプロセスが自分で終了した場合に、`EngineAnswered` を発行するかどうかを決定する。現在は、`LateAnswer` の `wait` が、遅れた `bestmove` とプロセスの終了を区別しないので、`EngineAnswered` と `EngineExited` の両方を発行する。`EngineAnswered` が先に届いた場合は、フロントエンドが S5 から S2 に遷移して、`isReady` が真になり、`EngineExited` が届くまでの間に、終了したプロセスに検討の開始を送る可能性がある。推奨する選択肢は、プロセスの終了では `EngineAnswered` を発行しないことである
- P2×E16: 評価関数または定跡のファイルを、同じパスのまま置き換えた後に、同じ設定で起動した場合の動作を決定する。現在は、設定だけを比較するので、置き換える前の内容を読み込んだプロセスをそのまま使用する。異なる設定の起動と、詰み探索と対局の準備では、ファイルのサイズと更新時刻を比較して、プロセスを起動し直す（`docs/state-transitions/engine-pool.md` の「イベント」の P2）。推奨する選択肢は、同じ設定の起動でも、ファイルのサイズと更新時刻を比較することである。理由は、利用者が起動し直しても、置き換えたファイルを読み込まないためである

### 画面で動作確認する

フロントエンドのテストは Tauri コマンドを置き換えていて、Rust のテストはテスト用のエンジンを使用しているので、次の組み合わせは、実際のエンジンで確認する。

- S0×E1、S1×E5、S2×E3、S2×E2: 実際のエンジンのプリセットを選択する。起動が完了した後に、プリセットのオプションの値を変更して保存する。その後に、プリセットの選択を解除する。期待する結果は、状態の語が「起動中…」「待機中」「起動中…」「待機中」「エンジンなし」の順に変わることである。状態の語は `docs/spec/screens/analysis-pane.md` の「状態の語」に記載している
- S1×E10: `isready` に `readyok` を返さないスクリプトを、エンジンとして登録したプリセットを選択して、30秒待つ。「起動を中止」を押す。期待する結果は、状態の語が「起動を中止しました」になり、スクリプトのプロセスが残らないことである（`docs/spec/features/engine-standardization.md` の「起動」の AC-59 と AC-5）
- S2×E11、S4×E9: 検討中に、エンジンのプロセスを OS のコマンドで終了させる。期待する結果は、状態の語が「エンジン終了」になり、「再起動」を押すと、「起動中…」の後に、盤の局面の探索を開始することである（`docs/spec/features/engine-standardization.md` の「エンジンの終了」の AC-12 と AC-14）
