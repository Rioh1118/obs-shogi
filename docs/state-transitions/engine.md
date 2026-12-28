# 状態遷移表: 検討のエンジンの起動と終了

対象は、検討に使用するエンジンのプロセスの起動と終了である。フロントエンドの状態は `src/entities/engine/model/provider.tsx` の `EngineProvider` が保持する。値は `src/entities/engine/model/reducer.ts` の `EngineState` と、ref の `lastRequestRef`、`lastTriedRuntimeRef`、`exitedRequestRef` である。Rust の状態は `src-tauri/src/engine/analysis/analyzer.rs` の `EngineAnalyzer` が保持する。値は `Startup`（`engine_id`、`cancel`、`generation`、`latest_request`、`started_by`、`started_with`）、`active_session`、`unanswered`、`start_gate` である。Tauri コマンドを処理して、イベントを発行するのは `src-tauri/src/engine/analysis/coordinator.rs` の `AnalysisCoordinator` である。1つのプロセスとの通信は `src-tauri/src/engine/protocol.rs` のアクターが処理する。

この文書は2つの表を記載する。フロントエンドの表（状態は S0 から S5、イベントは E1 から E15）と、Rust の表（状態は P0 から P4、イベントは E16 から E28）である。イベントの番号は、2つの表で続きの番号にしている。2つの表の後に、1つのプロセスとの通信（USI の状態機械の記号、アクターとハンドル、書き込み、プロセスを終了させる処理、待ち時間の上限）と、テスト用のエンジンを使用するテストを記載する。

次の内容はこの表に記載しない。検討のセッションの開始、中断、結果の反映は `docs/state-transitions/analysis.md` に、状態の語の遷移は `docs/state-transitions/engine-standardization.md` に、プロセスの待機と貸し出しは `docs/state-transitions/engine-pool.md` に、対局のエンジンは `docs/state-transitions/game-session.md` に、詰み探索は `docs/state-transitions/mate-search.md` に記載している。状態の語、ボタン、通知の文は `docs/spec/features/engine-standardization.md` と `docs/spec/screens/analysis-pane.md` に記載している。

確認する動作: 設定の変更、起動と停止の結果、エンジンの終了がどの順序で発生しても、フロントエンドの状態が、Rust が保持しているプロセスの状態と一致して、利用者が次の操作を実行できるか。

## 要約

- 組み合わせは、フロントエンドの表が90個、Rust の表が65個である。「テストなし」の組み合わせは33個である（フロントエンドが23個、Rust が10個）
- フロントエンドの表で、影響が最も大きい組み合わせは S1×E7 である。起動中にプリセットの選択を解除した場合に、停止の結果で S0 に遷移することを検査するテストがない。S0 に遷移しない場合は、同じプリセットを選択し直しても、起動しない
- Rust の表で、影響が最も大きい組み合わせは P4×E24 である。`stop` に `bestmove` を返していないプロセスが自分で終了した場合に、発行するイベントを検査するテストがない。現在の動作は `EngineAnswered` と `EngineExited` の両方を発行することで、順序は決まっていない
- 停止の失敗（E8）は、全部の状態でテストがない
- 「仕様なし」の組み合わせは3個である（S0×E9、S1×E9、S2×E9）。検討の拒否の通知のバーの「再起動」を、エンジンが S0、S1、S2 の間に押した場合の動作である
- フロントエンドのテストは、Tauri コマンドとイベントを、テスト用の関数に置き換えている。Rust のテストは、テスト用のエンジンを使用する。フロントエンドと Rust の両方を実行するテストと、実際のエンジンを使用するテストはない
- 次に実施する作業は、作成するテストが22件、決定する事項が2件、画面で動作確認する事項が3件である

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
- E8 が発生するのは、Tauri コマンドの呼び出しそのものが失敗した場合だけである。Rust の `shutdown_engine` には失敗を返す分岐があるが、`EngineAnalyzer` の `shutdown` が常に成功を返すので、この分岐は実行されない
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

| ID  | 名前                       | 条件式                      | 値を設定する箇所             |
| --- | -------------------------- | --------------------------- | ---------------------------- |
| P0  | プロセスなし               | `readiness()` が `Absent`   | `shutdown`、起動の処理の失敗 |
| P1  | 起動の処理中               | `readiness()` が `Starting` | `take_over`、`lend_idle`     |
| P2  | 起動済み                   | `Loaded`、セッションなし    | `publish`、`close_session`   |
| P3  | 起動済みで、セッションあり | `active_session` が `Some`  | `open_session`               |
| P4  | `stop` の応答なし          | `unanswered` が真           | `stop_within_grace`          |

- 状態は `EngineAnalyzer` が保持する1つのプロセスの状態である。プールに待機しているプロセスと、対局に貸したプロセスは含まない
- 「条件式」の列の `readiness()` は `EngineAnalyzer` の関数である。`Loaded` を返すのは、`Startup` の `engine_id` があり、そのプロセスが `EngineRegistry` にある場合である。`Starting` を返すのは、`Loaded` ではなく、起動の処理が `start_gate` を保持している場合である。`Absent` を返すのは、どちらでもない場合である
- P2 は、`readiness()` が `Loaded` で、`active_session` が `None` で、`unanswered` が偽の状態である。P4 では `active_session` は `None` である。中断の処理が、セッションを解放してから `stop` を送るためである
- P0 と P1 を `Startup` の `cancel` の値で区別しない。起動の処理が、取り消しと入力の検査（`validate_input`）以外の理由で失敗した場合は、`cancel` が `Some` のままで残るためである（`start_from`）。残った値は、次の `take_over` が置き換える。この値を参照する `reuse_loaded` と `lend_idle` は、プロセスがない P0 では、どちらも `None` を返す
- P2 には、プロセスが自分で終了した後の期間（E24 の後）と、書き込みが停滞した後の期間（E25 の後）を含む。`engine_id` と `EngineRegistry` の登録が残るためである。この期間のプロセスは、次の `take_over` が終了させる
- 中断の処理（`stop_session`、`stop_all_sessions`）は、セッションを解放してから `stop` を送って、`bestmove` を3秒（`ANALYSIS_STOP_GRACE`）まで待つ。待っている間の状態は P2 である。中断の処理は `search_turn` を保持しているので、待っている間に届いた E16、E17、E21、E22 は、中断の処理の完了を待つ。E28 は貸さない
- `Startup` の `generation` は起動の処理の世代で、`take_over` と `lend_idle` が進める。`latest_request` は、受け取り済みのリクエストの最大の番号である。`started_by` は、保持しているプロセスを起動したリクエストの番号である。`started_with` は、起動した設定（実行ファイルのパス、`StartInput`、起動の結果、`Origin`、`Applied`）である
- フロントエンドの状態との対応は、次のとおりである。S0 と S3 は P0 である。S1 は P1 である。S2 は P2 または P3 である。S4 は、終了したプロセスを保持している P2、または P0（E20 の `refill` の失敗）である。S5 は、理由が `noAnswer` の場合は P4 で、理由が `unwritable` の場合は P2 または P4 である
- フロントエンドの状態と一致しない期間は4つある。リクエストを送ってから、結果が届くまでの間。対局にプロセスを貸した後の起動の処理中（S2 で P1）。画面を読み込み直した直後（S0 で P2）。停止の失敗の後（S0 で、Rust の状態は確認できない）

## イベント（Rust）

| ID  | 名前                 | 発生元                          |
| --- | -------------------- | ------------------------------- |
| E16 | 起動のリクエスト     | `start_analysis_engine`         |
| E17 | 停止のリクエスト     | `shutdown_engine`               |
| E18 | 番号が古いリクエスト | E16、E17（`is_superseded`）     |
| E19 | 起動の処理の成功     | `start_from`                    |
| E20 | 起動の処理の失敗     | `start_from`                    |
| E21 | 検討の開始           | `start_analysis`                |
| E22 | 検討の中断           | `stop_analysis`                 |
| E23 | 探索の完了           | エンジンの `bestmove`           |
| E24 | プロセスの終了       | エンジン（`EngineEnd::Exited`） |
| E25 | 書き込みの停滞       | `run_writer`（`WRITE_TIMEOUT`） |
| E26 | `stop` の上限の経過  | `ANALYSIS_STOP_GRACE`           |
| E27 | 遅れた `bestmove`    | エンジン（`LateAnswer`）        |
| E28 | 対局への貸し出し     | `Lender` の `lend`              |

- E16、E17、E21、E22 は Tauri コマンドである。E16 と E17 は、番号が `latest_request` 以上の場合だけを指す。番号が `latest_request` より小さい場合は E18 である
- E19 と E20 は `start_from` の結果である。`start_from` は、E16 の起動（`start_engine`）と、E28 の後の起動（`refill`）の両方が呼び出す
- E21 と E22 の、セッションとフロントエンドの動作は `docs/state-transitions/analysis.md` に記載している。この表は、プロセスの状態が変わる動作だけを記載する
- E23 は、アプリが `stop` を送っていない探索に、エンジンが `bestmove` を返した場合である。`stop` を送った後の `bestmove` は、E22 の処理の中で受け取る。上限の後に返った場合は E27 である
- E24 は、アプリが終了させていないのに、プロセスが終了した場合である。アプリが終了させた場合（`EngineEnd::Requested`）は、イベントを発行しない
- E25 は、1行の書き込みが2秒（`WRITE_TIMEOUT`）の間完了しなかった場合である。プロセスは `EngineEnd::Stalled` の理由で、終了した状態になる
- E28 の条件と、貸した後のプロセスの状態は `docs/state-transitions/engine-pool.md` に記載している

4種類のイベントを確認した結果は、次のとおりである。

- 条件が成立しなくなるイベント: E24 と E25 が該当する。P2 と P3 では、フロントエンドにイベントを発行する。P1 では、起動の処理の失敗（E20）になる
- 値を変更しない再初期化: P2 の E16 で、設定が同じ場合が該当する。プロセスを変更しないで、番号だけを更新する（`reuse_loaded`）
- 処理の途中の利用者の操作: P1 の E16 と E17 が該当する。進行中の起動を取り消す
- 処理の失敗: E20 が該当する。E17 は失敗を返さない

## 遷移（Rust）

テストは `src-tauri/src/engine/analysis/analyzer.rs` の `tests::starting` と、`src-tauri/src/engine/analysis/coordinator.rs` の `tests` にある。項目には、ファイルの名前と、テストの関数の名前を記載している。`a_start_without_an_engine_is_refused_as_no_engine`、`a_path_with_a_newline_is_refused_before_starting`、`stopping_a_session_that_is_already_gone_succeeds`、`stopping_an_unknown_session_does_not_touch_the_running_one` の4件を除いて、この節の項目に記載したテストは、テスト用のエンジンを起動する。

### 全部の状態

- E18: 何も実行しない。`start_analysis_engine` は、種類が `cancelled` の失敗を返す。`shutdown_engine` は成功を返す
  - テスト: `analyzer.rs` の `an_older_start_request_does_not_replace_a_newer_one`（P2 で検査する）

### P0（プロセスなし）

- E16: `take_over` が、番号を `latest_request` に設定して、世代を進めて、`cancel` を設定する。P1 に遷移して、`start_from` を実行する。`validate_input` が失敗した場合は、プロセスを起動しないで、失敗を返して、P0 のままである
  - テスト: `analyzer.rs` の `a_start_returns_the_info_and_keeps_the_engine`、`a_path_with_a_newline_is_refused_before_starting`
- E17: 番号を `latest_request` に設定して、世代を進める。プロセスがないので、他の値を変更しない。成功を返す。テストなし
- E19、E20: 発生しない。起動の処理は P1 だけで実行する
- E21: `StartRefusalReason::NoEngine` で拒否する
  - テスト: `coordinator.rs` の `a_start_without_an_engine_is_refused_as_no_engine`、`a_failed_refill_is_reported_as_the_engine_ending`
- E22: `stop_search` が、待たないで `Stopped` を返す。イベントを発行しない
  - テスト: `coordinator.rs` の `stopping_a_session_that_is_already_gone_succeeds`
- E23、E24、E25、E26、E27: 発生しない。保持しているプロセスがない
- E28: 貸さない。テストなし

### P1（起動の処理中）

- E16: `take_over` が、進行中の起動の `CancellationToken` を取り消す。進行中の起動は `Cancelled` で返る。進行中の起動の処理が終了した後に（`start_gate`）、新しい設定で `start_from` を実行する。P1 のままである。新しい設定の `validate_input` が失敗した場合も、進行中の起動を取り消して、P0 に遷移する
  - テスト: `analyzer.rs` の `a_newer_start_replaces_the_one_still_loading`、`an_unsendable_option_still_replaces_the_start_in_flight`
- E17: `take_over` が、進行中の起動の `CancellationToken` を取り消して、`cancel` を `None` にする。進行中の起動は、起動中のプロセスを終了させて、`Cancelled` で返る。P0 に遷移する。`usiok` と `readyok` を待たない
  - テスト: `analyzer.rs` の `stopping_while_loading_cancels_and_leaves_nothing`、`stopping_before_usiok_cancels_without_waiting_for_the_limit`
- E19: `publish` が、`cancel` を `None` に、`started_by` をリクエストの番号に、`engine_id` を起動したプロセスに設定して、P2 に遷移する。`remember` が `started_with` を設定する。`watch_engine_end` が、プロセスの終了の監視を開始する。`publish` の時点で世代が進んでいた場合は、起動したプロセスを終了させて、`Cancelled` を返す
  - テスト: `analyzer.rs` の `a_start_returns_the_info_and_keeps_the_engine`、`started_by_names_the_request_that_started_the_running_engine`、`coordinator.rs` の `an_idle_analysis_engine_is_lent_to_a_game_and_another_is_started`（`refill` の場合）
- E20: P0 に遷移する。E16 の起動の場合は、失敗の種類を返して（`start_failure::describe`）、フロントエンドは S3 になる。`refill` の場合は、`EngineExited`（番号は貸す前の起動の番号、`last_output` は `None`）を発行して、フロントエンドは S4 になる。取り消しによる失敗（`Cancelled`）では、イベントを発行しない
  - テスト: `analyzer.rs` の `an_engine_that_dies_during_the_path_check_fails_with_its_output`、`coordinator.rs` の `a_failed_refill_is_reported_as_the_engine_ending`
- E21: 起動の処理の完了を待つ（`wait_started`）。完了した後に、P2 の場合は P2×E21 の処理を実行して、P0 の場合は P0×E21 の処理を実行する
  - テスト: `coordinator.rs` の `a_start_waits_for_the_engine_being_started`、`a_start_during_the_refill_waits_for_it`
- E22: `stop_search` が、待たないで `Stopped` を返す。イベントを発行しない。テストなし
- E23、E26、E27: 発生しない。保持しているプロセスがない
- E24: 起動中のプロセスが終了した場合は、起動の手順が失敗して、E20 と同じ動作になる
  - テスト: `analyzer.rs` の `an_engine_that_dies_during_the_path_check_fails_with_its_output`
- E25: 起動の手順の書き込みが停滞した場合は、起動の手順が失敗して、E20 と同じ動作になる。テストなし
- E28: 貸さない。起動の処理が `start_gate` を保持しているためである。テストなし

### P2（起動済み）

- E16: 実行ファイルと設定が `started_with` と同じで、プロセスが探索中ではない場合は、プロセスを変更しないで、保存している起動の結果を返す（`reuse_loaded`）。`latest_request` と `started_by` を新しい番号に設定する。P2 のままである。他の場合は、`take_over` がプロセスをプールに待機させて（`park_or_drop`）、P1 に遷移する。`start_from` は、プールに待機しているプロセスのうち、起動の方法（`Origin`）と、`is_heavy` が真を返すオプションの値が同じプロセスを借りて、値を送り直す（`borrow`）。借りるプロセスがない場合は、新しいプロセスを起動する。借りる条件は `docs/state-transitions/engine-pool.md` に記載している
  - テスト: `analyzer.rs` の `the_engine_is_kept_for_the_same_settings_and_parked_for_others`、`a_light_value_change_is_sent_to_the_same_engine`、`a_searching_engine_is_replaced_even_for_the_same_settings`
- E17: `take_over` がプロセスをプールに待機させて、P0 に遷移する。プロセスが終了した状態の場合は、`EnginePool` の `park` が、待機させないで終了させる。`engine-exited` を発行しない
  - テスト: `analyzer.rs` の `a_start_returns_the_info_and_keeps_the_engine`（停止の後に、プロセスが `EngineRegistry` に残ること）、`coordinator.rs` の `an_engine_we_shut_down_is_not_reported`
- E19、E20: 発生しない。起動の処理は P1 だけで実行する
- E21: 局面を保持して（`set_position`）、セッションを開始して（`open_session`）、`position` と `go infinite` を送る。P3 に遷移する
  - テスト: `coordinator.rs` の `a_position_during_a_search_goes_out_only_after_the_stop`
- E22: セッションがなく、停止する探索がないので、`Stopped` を返す。テストなし
- E23: 発生しない。`stop` を送っていない探索がない
- E24: `watch_engine_end` が `EngineExited`（番号と、プロセスの直前の出力）を発行する。`engine_id` が残るので、P2 のままである。中断の処理が `bestmove` を待っている間に終了した場合は、中断の処理は `Stopped` を返す
  - テスト: `coordinator.rs` の `an_engine_that_exits_while_idle_is_reported`、`an_engine_that_exits_on_stop_is_stopped`
- E25: 発生するのは、中断の処理が送った `stop` の書き込みが停滞した場合である。中断の処理は `Stopped` を返す。`watch_engine_end` が、理由が `Unwritable` の `EngineUnresponsive` を発行する。P2 のままである。テストなし
- E26: `unanswered` を真にして、P4 に遷移する。中断の処理は `Unanswered` を返す。`report_stop` が、理由が `NoAnswer` の `EngineUnresponsive`（番号は `started_by`）を発行する。遅れた `bestmove` を待つタスクと、`EngineAnswered` を発行するタスクを開始する
  - テスト: `coordinator.rs` の `an_engine_that_does_not_answer_stop_gets_no_next_position`
- E27: 発生しない。`unanswered` が偽である
- E28: `lend_idle` の条件を満たす場合は、プロセスを対局に貸す。`engine_id` を `None` にして、世代を進めて、P1 に遷移する。`refill` が、同じ設定のプロセスを、貸す前の起動と同じ番号で起動する。フロントエンドにイベントを発行しない。条件を満たさない場合は、貸さない
  - テスト: `coordinator.rs` の `an_idle_analysis_engine_is_lent_to_a_game_and_another_is_started`、`a_searching_or_unfit_analysis_engine_is_not_lent`

### P3（起動済みで、セッションあり）

- E16: 先に、セッションを解放して、探索を停止する（`stop_all_sessions`）。`bestmove` が返った場合は、P2×E16 の処理を実行する。3秒の間返らない場合は、E26 の後に、P4×E16 の処理を実行する
  - テスト: `coordinator.rs` の `a_light_value_change_during_analysis_keeps_the_engine`
- E17: 先に、セッションを解放して、探索を停止する。停止が失敗した場合も、処理を続行する。`bestmove` が返った場合は、P2×E17 の処理を実行する。3秒の間返らない場合は、E26 の後に、P4×E17 の処理を実行する
  - テスト: `coordinator.rs` の `shutting_down_during_a_silent_search_ends_the_engine`（`bestmove` が返らない場合を検査する。`bestmove` が返る場合に、プロセスを待機させることを検査するテストはない）
- E19、E20: 発生しない。起動の処理は P1 だけで実行する
- E21: 実行中のセッションを解放して、`stop` を送って、`bestmove` を待つ。その後に、新しい局面の `position` と `go infinite` を送って、新しいセッションを開始する。P3 のままである。`bestmove` が3秒の間返らない場合は、E26 の後に、P4×E21 の処理を実行する
  - テスト: `coordinator.rs` の `a_position_during_a_search_goes_out_only_after_the_stop`、`a_start_with_a_position_supersedes_the_running_analysis`
- E22: セッションを解放して、`stop` を送る。`bestmove` が返ると、`Stopped` を返して、P2 に遷移する。完了のイベントを発行しない。指定したセッションが、実行中のセッションと異なる場合は、失敗を返して、値を変更しない
  - テスト: `coordinator.rs` の `the_answer_to_a_stop_is_not_a_completion`、`stopping_an_unknown_session_does_not_touch_the_running_one`
- E23: 完了のイベントを発行して、セッションを解放する。P2 に遷移する
  - テスト: `coordinator.rs` の `a_search_the_engine_ended_itself_is_reported_and_frees_the_seat`、`the_seat_is_free_by_the_time_the_completion_is_told`
- E24: `EngineExited`（番号と、プロセスの直前の出力）を発行する。完了のイベントを発行しない。セッションを解放して、P2 に遷移する
  - テスト: `coordinator.rs` の `an_engine_that_exits_during_a_search_is_reported_with_its_start`
- E25: 発生するのは、検討の開始が送った `position` または `go` の書き込みが停滞した場合である。セッションを解放して、`StartRefusalReason::Unreachable` で拒否する。`watch_engine_end` が、理由が `Unwritable` の `EngineUnresponsive` を発行する。P2 に遷移する
  - テスト: `coordinator.rs` の `an_engine_that_stops_reading_is_reported_as_unwritable`、`a_start_that_could_not_be_written_says_so`
- E26、E27: 発生しない。中断の処理は、セッションを解放してから `stop` を送るので、上限の経過は P2 で発生する
- E28: 貸さない
  - テスト: `coordinator.rs` の `an_analysis_engine_with_a_session_is_not_lent`、`a_searching_or_unfit_analysis_engine_is_not_lent`

### P4（`stop` の応答なし）

- E16: `stop_all_sessions` が、待たないで `Unanswered` を返して、`EngineUnresponsive` をもう1件発行する。`reuse_loaded` は `None` を返す。`take_over` は、プロセスを待機させないで、`unanswered` を偽にして、`quit` を送らないで終了させる（`drop_engine`、`EngineRegistry::kill`）。P1 に遷移して、新しいプロセスを起動する。`unanswered` が偽になるので、`EngineAnswered` を、終了させたプロセスの起動の番号で発行する
  - テスト: `coordinator.rs` の `restarting_an_unresponsive_engine_kills_it_without_quit`（`quit` を送らないことと、新しいプロセスで検討を開始できることを検査する。イベントは検査していない）
- E17: E16 と同じ方法でプロセスを終了させて、P0 に遷移する。`quit` を送らないことを検査するテストは、P3×E17 と P4×E16 のテストだけである。テストなし
- E19、E20: 発生しない。起動の処理は P1 だけで実行する
- E21: `stop_all_sessions` が `Unanswered` を返すので、`StartRefusalReason::Unreachable` で拒否する。`position` と `go` を送らない。`EngineUnresponsive` をもう1件発行する
  - テスト: `coordinator.rs` の `an_engine_that_does_not_answer_stop_gets_no_next_position`（拒否することと、`position` と `go` を送らないことを検査する。2件目のイベントは検査していない）
- E22: 待たないで `Unanswered` を返す。`stop` を送り直さない。`EngineUnresponsive` をもう1件発行する
  - テスト: `coordinator.rs` の `an_engine_that_does_not_answer_stop_gets_no_next_position`
- E23: 発生しない。`stop` を送った後の `bestmove` は E27 である
- E24: 遅れた `bestmove` を待つタスク（`wait_for_late_answer`）が `unanswered` を偽にして、`EngineAnswered` を発行する。`watch_engine_end` が `EngineExited` を発行する。2つのイベントの順序は決まっていない。P2 に遷移する。テストなし
- E25、E26: 発生しない。P4 では、保持しているプロセスにコマンドを送らない
- E27: `unanswered` を偽にして、P2 に遷移する。`EngineAnswered`（番号は `started_by`）を発行する。完了のイベントを発行しない
  - テスト: `coordinator.rs` の `a_late_answer_lets_the_next_position_through`
- E28: 貸さない。テストなし

## 1つのプロセスの USI の状態

1つのプロセスとの USI の通信は、ライブラリ `oxshogi-usi` の状態機械 `UsiMachine` が判定する。`src-tauri/Cargo.toml` が指定するバージョンは `=0.3.0` である。状態機械のコードは、このリポジトリにない。状態と入力の組み合わせごとの動作は、この文書には記載しない。ライブラリのコードのコメントは、組み合わせの表が、ライブラリのリポジトリの `docs/state-transitions/usi-machine.md` にあると記載している。公開されているパッケージにはこのファイルが含まれていないので、内容は確認していない。次の記号は、Rust のコードのコメントが参照しているので、名前との対応だけを記載する。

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

- L1 から L9 は、エンジンが返した行と、出力の終了である。L1 は `id`、L2 は `option`、L3 は `usiok`、L4 は `readyok`、L5 は `info`、L6 は `checkmate`、L7 は `bestmove`、L8 は出力の終了、L9 は構文解析できない行である。このリポジトリでは、読み取りのタスク（`start_reading`）が、`Input::Line` と `Input::OutputEnded` としてアクターに送る
- W1 は書き込みの停滞である。書き込みのタスク（`run_writer`）が、`Input::WriteStalled` としてアクターに送る
- R1 から R11 は、ハンドルのリクエストである（`Input::Ask`）。R1 は名前の問い合わせ（`identify`）、R2 は準備（`prepare`）、R3 は値の確認（`check_value`）、R4 は新しい対局（`new_game`）、R5 は探索（`search`）、R6 は `ponderhit`、R7 は探索の停止（`Search` の `stop`）、R8 は探索の破棄（`Search` の `Drop`）、R9 は終局（`game_over`）、R10 は `quit`、R11 は kill（`kill_engine`）である
- Q5 の理由は `EngineEnd` の3つの値である。`Requested` はアプリが終了させた場合、`Exited` はプロセスが自分で終了した場合、`Stalled` は書き込みが停滞した場合である
- Rust の表の状態との対応は、次のとおりである。P2 は Q2 である。中断の処理が `stop` を送る前は Q3 で、送った後は Q4 である。P3 は Q3 である。P4 は Q4 である。E24 と E25 の後の P2 は Q5 である
- 判断した時点の調査では、状態機械は時計と入出力を保持しない。アクターが状態機械を保持して、入力を届いた順に渡して、状態機械が返した `Effect` を、返した順に実行する
- 応答を待つ時間の上限は、手順（`UsiProtocol` と `Search` の関数）が保持する。状態機械は保持しない。Q4 は、待っている呼び出し側が待つことを中止しても、Q4 のままである。検査するテストは `src-tauri/src/engine/protocol/search.rs` の `a_stop_without_bestmove_is_unanswered_at_the_limit` である
- 判断した時点の調査では、状態と入力の全部の組み合わせを、ライブラリのテスト（`#[test]` が35件）が検査する。1つのテストが、8つの状態を全部作成して、1つの入力を渡して、返した `Effect` と、遷移した状態を、状態ごとに照合する。このリポジトリのテストは、同じ動作を、テスト用のエンジンのプロセスで実行する
- 判断した時点の調査では、名前の問い合わせは、準備と独立して進行する（ライブラリの `Naming`）。`usi` に何も返さないエンジンも、準備と探索を実行できる。そのエンジンに、Q3、Q3p、Q4 で名前の問い合わせを依頼した場合は、拒否する。`id` と `option` の行は、名前の問い合わせが完了するまでの間、どの状態でも収集する
- 探索の停止（R7）の結果に、「停止する探索がない」という値はない。`StopAnswer` の値は、`Answered`、`Unanswered`、`Unreachable` の3つである。探索は、`bestmove`（詰み探索の場合は `checkmate` も）が返るか、プロセスが終了するまで終了しないので、停止する前に探索が終了していた場合も `Answered` になる
- Q5 でリクエストを拒否する文は、理由ごとに別の文である（`src-tauri/src/engine/protocol/machine.rs` の `closed_error`）。`Requested` は `GONE`、`Exited` は `CLOSED`、`Stalled` は `STALLED` である。検査するテストは `the_closed_texts_are_the_texts_of_the_machine` である
- 前の探索の行を、次の探索が受け取ることは、Q4 が防止する。Q4 の間は、次の探索を拒否する。探索の手順（`UsiProtocol::search`）は、前の探索の終了を10秒（`PREVIOUS_SEARCH_LIMIT`）まで待ってから、探索を依頼する。`stop` に上限の時間まで `bestmove` が返らなかった探索でも、`LateAnswer` を破棄したかどうかに関係なく、遅れた `bestmove` が届くまで、次の探索を開始しない。検査するテストは `search.rs` の `a_search_started_after_a_dropped_one_does_not_take_its_bestmove` と `a_late_answer_can_be_waited_for_and_holds_back_the_next_search` である
- エンジンが返した行のうち、1行の上限（`src-tauri/src/engine/child.rs` の `MAX_LINE`。1024 × 1024 バイト）を超えた行は、上限で切断する。切断した行は、状態機械に渡さない。`option` の行と `checkmate` の行は、切断した行でも、状態機械に渡す（`read_even_when_cut`）。検査するテストは `search.rs` の `a_cut_checkmate_line_still_answers_a_mate_search` と `a_cut_info_line_is_not_passed_on` である。判断した時点の調査では、エンジンのオプションの定義の数の上限は512（ライブラリの `MAX_OPTIONS`）で、量の上限は 1024 × 1024 バイト（ライブラリの `MAX_DECLARED_BYTES`）である

## アクターとハンドル

- アクター（`protocol.rs` の `run_actor`）は、タスク1つである。状態機械、チケットごとの結果の送信先、子プロセス、探索の行の送信先、書き込みのキューの送信側を保持する（`UsiActor`）。入力は、1つのチャネル（`Input`）で届く。入力は、ハンドルのリクエスト、読み取りの行、出力の終了、書き込みの停滞の4種類である。入力の処理（`UsiActor::handle`）は同期で、`await` を実行しない
- ハンドルは2つの型に分ける。`UsiProtocol` は、手順、終了の監視、直前の出力を提供する。呼び出し側と `Search` が保持する。`EngineShutdown` は `quit` と kill を提供する。`EngineRegistry` だけが保持する。`EngineShutdown` を使用しているファイルは、`protocol.rs` と `src-tauri/src/engine/registry.rs` の2つである
- `EngineEndWatch` と `LateAnswer` は、アクターへの送信側を保持しないので、アクターを継続させない。読み取りのタスクと書き込みのタスクは、アクターへの送信側を弱い参照で保持する

アクターの動作のうち、状態機械の入力に対応しない動作は、次の8つである。

1. ハンドルを全部破棄した場合は、アクターが終了する。終了する前に kill を状態機械に渡して、子プロセスも終了する。検査するテストは `protocol.rs` の `dropping_the_protocol_ends_the_process`、`dropping_the_protocol_while_waiting_for_readyok_ends_the_process`、`dropping_the_protocol_during_a_search_ends_the_process` である
2. `LateAnswer` を保持したままハンドルを全部破棄した場合も、アクターが終了する。`LateAnswer` は `GONE` の理由で返る。検査するテストは `protocol.rs` の `a_late_answer_does_not_keep_a_dropped_engine_alive` である
3. 探索の手順を、結果を受け取る前に破棄した場合は、`Search` の `Drop` が `stop` を依頼する。検査するテストは `search.rs` の `a_search_dropped_while_writing_does_not_hold_the_engine` と `dropping_a_search_writes_stop` である
4. kill の完了を確認するのは、依頼した側である（`EngineShutdown` の `kill_engine`。上限は `KILL_TIMEOUT`）。確認している間も、アクターは次のリクエストを処理して、終了した状態の拒否を返す。検査するテストは `analyzer.rs` の `stopping_before_usiok_cancels_without_waiting_for_the_limit` と、`protocol.rs` の `a_stuck_write_does_not_block_the_kill` である
5. 書き込みが停滞した場合は、書き込みのタスクが、停滞した書き込みに結果を返す前に、アクターに通知する。結果を受け取った手順は、アクターが終了した状態になったことを確認してから返る（`Handle::finish`。上限は `CLOSED_SEEN_LIMIT`）。検査するテストは `protocol.rs` の `a_stalled_write_is_seen_as_stalled_as_soon_as_it_returns` と、`coordinator.rs` の `an_engine_that_stops_reading_is_reported_as_unwritable` である
6. 探索中にプロセスが終了した場合は、`Search::next_line` が、終了した状態を確認してから、届かない理由を作成する（`Handle::closed_reason`）。検査するテストは `search.rs` の `a_search_cut_by_the_kill_says_we_stopped_it` である
7. 出力の終了と書き込みの停滞が重なった場合は、先に届いた入力で終了して、理由を変更しない。このリポジトリにテストはない
8. 出力の終了は、読み取りの送信側（`Reading`）がドロップされるときに、行の後に送る。検査するテストは `protocol.rs` の `the_line_after_the_output_ends_carries_the_exit` と、`coordinator.rs` の `an_instant_bestmove_is_not_lost` である

## 書き込み、プロセスの終了、出力の終了の検出

- エンジンへの書き込みは、1つのキューで処理する（`protocol.rs` の `run_writer`）。アクターがキューに追加した順序が、エンジンに届く順序になる。1行の書き込みの上限（`WRITE_TIMEOUT`）も、この1か所で指定する。上限を超えた場合は、アクターに書き込みの停滞を通知して、その後の書き込みを `STALLED` の理由で拒否する
- プロセスを終了させる処理は2つある。`EngineRegistry` の `shutdown` は、`quit` を送って、プロセスの終了を300ミリ秒（`QUIT_GRACE`）まで待ってから、kill を実行する。`EngineRegistry` の `kill` は、`quit` を送らないで、kill を実行する。`kill` を使用するのは、`stop` に `bestmove` を返していないプロセスを終了させる場合である（`drop_engine`）。検査するテストは `registry.rs` の `shutdown_sends_quit_before_ending_the_engine`、`shutdown_returns_as_soon_as_the_engine_exits_on_quit`、`every_way_of_ending_ends_an_engine_that_ignores_quit` である
- kill は、標準入力を閉じてから、プロセスにシグナルを送る（`child.rs` の `start_kill` と `signal_group`）。unix では、プロセスを独立したプロセスグループで起動して（`process_group(0)`）、プロセスグループにシグナルを送る。スクリプトから起動したエンジン（子プロセスの子）も終了する。子プロセスが先に終了していた場合（`KillOutcome::AlreadyExited`）と、unix 以外では、子プロセスの子は、標準入力の終了だけで停止する。検査するテストは `child.rs` の `killing_a_wrapper_also_ends_its_children`、`a_grandchild_that_ignores_term_still_ends`、`kill_is_not_blocked_by_a_stuck_write` である
- エンジンの出力の終了は、アクターが検出する。読み取りが終了する原因は、標準出力の終了と、読み取りの失敗の2つである。どちらの場合も `Reading` がドロップされて、`Input::OutputEnded` をアクターに送るので、1か所で検出できる

## 待ち時間の上限

| 定数                    | 値        | 待つ対象                               |
| ----------------------- | --------- | -------------------------------------- |
| `SPAWN_TIMEOUT`         | 10秒      | プロセスの起動                         |
| `USI_OK_TIMEOUT`        | 30秒      | `usi` に返す `usiok`                   |
| `READY_TIMEOUT`         | 120秒     | `isready` に返す `readyok`（対局）     |
| `BOOK_PATH_CHECK_LIMIT` | 5秒       | 定跡のパスの値の確認に返す `usiok`     |
| `EVAL_STAT_TIMEOUT`     | 2秒       | 評価関数と定跡のファイルの情報の取得   |
| `WRITE_TIMEOUT`         | 2秒       | 1行の書き込み                          |
| `CLOSED_SEEN_LIMIT`     | 1秒       | アクターが終了した状態になること       |
| `PREVIOUS_SEARCH_LIMIT` | 10秒      | 前の探索の終了                         |
| `ANALYSIS_STOP_GRACE`   | 3秒       | 検討の `stop` に返す `bestmove`        |
| `QUIT_GRACE`            | 300ミリ秒 | `quit` の後のプロセスの終了            |
| `KILL_TIMEOUT`          | 2秒       | kill の後のプロセスの終了              |
| `SETTLE_OUTPUT`         | 200ミリ秒 | 標準エラー出力の読み取りの完了         |
| `SLOW_START_MS`         | 30秒      | 「起動を中止」の表示（フロントエンド） |

- 検討のエンジンの起動では、`readyok` を待つ時間に上限がない（`src-tauri/src/engine/analysis/start.rs` が、上限を指定しないで `checked_prepare` を呼び出す）。`readyok` を返さないエンジンでは、P1 と S1 が継続する。上限を指定しない理由は、初回の読み込みに長い時間がかかるエンジン（ディープラーニングのエンジン）を、起動の失敗にしないためである。利用者は「起動を中止」（S1×E10）で中止できる。対局のエンジンの起動では、`READY_TIMEOUT` を指定する（`src-tauri/src/engine/game/start.rs`）
- `SETTLE_OUTPUT` は、終了したプロセスの直前の出力を取得する前に（`final_output`）、標準エラー出力の読み取りの完了を待つ時間である
- 対局の上限は `docs/state-transitions/game-session.md` に、詰み探索の上限は `docs/state-transitions/mate-search.md` に、プロセスの待機の上限は `docs/state-transitions/engine-pool.md` に記載している

## テスト用のエンジンを使用するテスト

- この表の範囲のファイルにある、テスト用のエンジンのプロセスを起動するテストは、74件である。`analyzer.rs` の `tests::starting` が14件、`coordinator.rs` の `endings` が31件、`protocol.rs` の `with_a_process` が15件、`search.rs` の `with_a_process` が14件である。他に、`#[ignore]` を指定した測定のテストが、`protocol.rs` に2件ある。全部のテストに `#[cfg(unix)]` を指定している
- フロントエンドのテストは、Tauri コマンドとイベントを、テスト用の関数に置き換えている。フロントエンドと Rust の両方を実行するテストと、実際のエンジンを使用するテストはない

次の8件は、1つのプロセスとの通信の実装を変更した場合に、動作が変わらないことを確認するテストである。T1 から T6 は `src-tauri/src/engine/game/session.rs` の `with_an_engine` に、T9 と T10 は `protocol.rs` の `with_a_process` にある。`session.rs` のコメントが、T1 から T6 の記号を参照している。

- T1: 対局で、エンジンの手番に返った `bestmove` が指し手になる。`an_engine_bestmove_becomes_the_move_and_waits_for_the_ruling`
- T2: 予想と異なる指し手が指された場合に、先読みを停止して、停止した探索の `bestmove` を指し手にしない。`a_missed_ponder_is_stopped_and_its_bestmove_is_not_taken`
- T3: 予想した指し手が指された場合に、`ponderhit` を送って、その探索の `bestmove` を指し手にする。`a_ponder_hit_sends_ponderhit_and_takes_that_bestmove`
- T4: `stop` に `bestmove` を返さないエンジンに、`gameover` を送らない。`an_engine_that_ignores_stop_loses_and_gets_no_gameover`、`ending_the_game_during_a_search_that_ignores_stop_writes_no_gameover`
- T5: 探索中に終了したエンジンで、対局が終局する。`an_engine_that_exits_while_searching_ends_the_game`
- T6: 終局した場合に、探索していないエンジンに `gameover` を送る。`an_idle_engine_gets_gameover_when_the_game_ends`
- T9: `usiok` の前に `id name` を返さないエンジンを拒否する。`an_engine_without_a_name_is_refused_with_no_id_name`
- T10: 探索中にハンドルを全部破棄すると、プロセスが終了する。`dropping_the_protocol_during_a_search_ends_the_process`

T7 と T8 の記号は使用していない。T4 の1件目のテストは、対局の `SEARCH_STOP_GRACE`（5秒）を実際に待つ。T1 から T6 の対局の動作は `docs/state-transitions/game-session.md` に記載している。

## 不変条件

1 から 5 は1つのプロセスとの通信の条件で、6 から 13 は起動と終了の条件である。判断した時点の調査では、1 から 5 のうち状態機械が保証する部分は、ライブラリのテストが検査する。

1. エンジンに書き込む行の順序は、状態機械が返した順序と同じである。アクターは、状態機械を進めた処理と同じ処理の中で、書き込みをキューに追加して、間に `await` を実行しない（`UsiActor::step`）。エンジンが受け取った行の順序を検査するテストは、`coordinator.rs` の `a_position_during_a_search_goes_out_only_after_the_stop` である
2. 1つのプロセスで実行する探索は1つ以下である。`bestmove` と、詰み探索の `checkmate` は、実行中の探索、または停止を待っている探索だけに対応する。検査するテストは `search.rs` の `a_search_started_after_a_dropped_one_does_not_take_its_bestmove` である
3. 探索中と、停止を待っている間（Q3、Q3p、Q4）は、`setoption`、`isready`、`usi`、`usinewgame`、`position`、`go`、`gameover` を書き込まない。`position` と `go` を検査するテストは、`coordinator.rs` の `an_engine_that_does_not_answer_stop_gets_no_next_position` である。`gameover` を検査するテストは T4 である
4. 待っている手順は、必ず結果を受け取る。結果は、行、出力の終了、書き込みの停滞、kill のどれかで届く。検査するテストは、`search.rs` の `an_engine_that_exits_on_stop_is_unreachable`（出力の終了）、`protocol.rs` の `a_stalled_write_is_seen_as_stalled_as_soon_as_it_returns`（書き込みの停滞）、`analyzer.rs` の `stopping_while_loading_cancels_and_leaves_nothing`（kill）である
5. 終了した状態（Q5）から、他の状態に遷移しない。終了の理由は、`Requested` を他の理由より優先する。検査するテストは `search.rs` の `a_search_cut_by_the_kill_says_we_stopped_it` である
6. S2 の場合は、`activeRuntime` が、Rust が保持しているプロセスを起動した設定と一致する。番号が古い起動の結果は反映しない（E14）。`activeRuntime` は、起動を開始した時点の設定のコピーである。検査するテストは「起動した設定は、渡された設定の写しを持つ」と「起動中に設定が変わったら、その設定で起動し直す」である
7. フロントエンドが、停止の成功（E7）で S0 に遷移した場合は、Rust は P0 である。Rust の側を検査するテストは、`analyzer.rs` の `a_start_returns_the_info_and_keeps_the_engine` である。停止の失敗（E8）で S0 に遷移した場合は、この条件を満たさない可能性がある。マウントの直後の S0 では、Rust が P2 の場合がある
8. S3 から復帰する操作が、常にある。操作は、設定の変更（E3）、「もう一度起動」（E9）、プリセットの選択の解除（E2）である。「もう一度起動」を表示しない失敗の種類は `invalidValue` の1つで、この場合は E3 で復帰する。検査するテストは「設定を直せば、失敗したままでも起動し直す」と、`engineFailureBridge.test.tsx` の「「もう一度起動」を出さない種類は、設定を直せば自動で起動し直すと言う」である
9. S1 から復帰する操作が、常にある。検討のエンジンの起動では `readyok` を待つ時間に上限がないが、30秒の後に「起動を中止」（E10）を表示する。検査するテストは「起動をやめたら、同じ設定では起動し直さずに止まる」、`src/entities/engine/model/__tests__/useSlowStart.test.tsx` の「越えたら立ち、起動の段階を抜けたら倒れる」、`engineFailureBridge.test.tsx` の「起動中が長引いたら、止めるボタンを持つ帯を出す」である
10. S3、S4、S5 では、同じ設定のままでは、自動で起動し直さない（E4）。検査するテストは「同じ値の設定が来ても、失敗したまま再トライしない」と、2件ある「同じ設定のままでは自分で起動し直さない」である
11. Rust は、受け取り済みの番号より古い番号のリクエストで、値を変更しない（E18）。`engine_id` を設定するのは、起動の処理の世代が最新の場合だけである（`publish`）。検査するテストは `analyzer.rs` の `an_older_start_request_does_not_replace_a_newer_one` と `a_newer_start_replaces_the_one_still_loading` である
12. `unanswered` が真の間（P4）は、保持しているプロセスに `position` と `go` を送らない。検査するテストは `coordinator.rs` の `an_engine_that_does_not_answer_stop_gets_no_next_position` である
13. アプリが外したプロセスについて、`engine-exited` を発行しない。検査するテストは `coordinator.rs` の `an_engine_we_shut_down_is_not_reported` である

## 設計の判断

- 停止は、進行中の起動の完了を待たない（S1×E2、P1×E17）。待つ実装にすると、`readyok` を返さないエンジンを選択した場合に、停止も完了しなくなるためである。停止の結果を待っている間に、次の起動を開始していた場合は、停止の結果で S0 に遷移しない（E14）。遷移すると、`lifecycleStepOf` が、同じ設定でもう1回起動するためである
- 起動中に別の設定に変更された場合は、進行中の起動の結果を待たないで、新しい設定で起動する（S1×E3）。進行中の起動を、新しい設定の起動として使用する処理はない。使用すると、前の設定の起動の結果を、新しい設定の結果として `activeRuntime` に設定するためである
- 「起動を中止」では、S0 ではなく、S3（失敗の種類は `cancelled`）に遷移する（S1×E10）。S0 に遷移すると、設定が選択されたままなので、エフェクトが同じ設定で起動し直すためである
- S3 と S4 で、同じ設定のままでは自動で起動し直さない理由と、2つの設定が同じかどうかの判定は、`docs/spec/features/engine-standardization.md` の「起動」と「エンジンの終了」に記載している
- `stop` に `bestmove` を返さないエンジン（P4）を、アプリが自動で終了させない理由は、`docs/spec/features/engine-standardization.md` の「設計の判断」に記載している
- リクエストの番号は Rust にも渡す。Tauri コマンドは別々のタスクで実行されるので、フロントエンドが呼び出した順序と、Rust が処理する順序が逆になる場合があるためである。Rust は、受け取り済みの番号より古いリクエストを、何も実行しないで拒否する（E18）。フロントエンドが結果を破棄する古い起動が、新しいリクエストの処理を取り消すことを防止する
- リクエストの番号は、現在の時刻を下限にする（`nextRequestNumber`）。Rust の `latest_request` は、アプリのプロセスが動作している間は残る。画面を読み込み直した後に、フロントエンドが番号を1から数え直すと、Rust が全部のリクエストを E18 として拒否するためである。検査するテストは「番号は時刻を下限にしていて、0 から数え直さない」である
- 同じ設定の起動のリクエストには、保持しているプロセスをそのまま返す（P2×E16 の `reuse_loaded`）。ワークスペースを切り替えて画面を読み込み直すと、フロントエンドは S0 から同じ設定で起動する。この場合に、評価関数と定跡の読み込みを繰り返さないためである
- 検討から外したプロセスは、終了させないで、プールに待機させる（`park_or_drop`）。別の設定の起動（E16）と停止（E17）のどちらも、前のプロセスを待機させる。`is_heavy` が偽を返すオプションの値（例: `Threads`）だけが異なる設定に変更する場合は、待機させた同じプロセスを借りるので、プロセスを起動し直さない。`stop` に `bestmove` を返していないプロセス（P4）は、待機させないで終了させる
- 対局にプロセスを貸した場合（P2×E28）は、フロントエンドにイベントを発行しないで、S2 のままにする。貸した後の起動の処理中に届いた検討の開始は、起動の完了を待つ（P1×E21）。起動し直せなかった場合だけ、`engine-exited` を発行する
- `shutdown_engine` は、プロセスを外す前に、検討のセッションを解放して、探索を停止する（P3×E17）。停止が失敗した場合も、セッションの解放と、プロセスを外す処理を続行する
- 「もう一度起動」を表示する失敗の種類は、`ENGINE_START_FAILURE_NOTICES` だけで定義する。この表には、種類の一覧を記載しない
- Q5 でリクエストを拒否する文を、終了の理由ごとに別の文にする。利用者に表示する説明と、次の操作が異なるためである
- 書き込みの上限を、書き込みのキューの1か所で指定する。上限が有効なのは、書き込みが非同期であるためである（`ChildWriter` の `write_line`）
- T4 の1件目のテストは5秒を待つが、`#[ignore]` を指定しない。1つのプロセスとの通信の実装を変更した場合に、動作が変わらないことを確認するテストなので、毎回実行するためである
- 読み取れない行のログは、`SKIPPED_LINE_LOG_INTERVAL` の間隔で、件数をまとめて出力する。読み取れない `info` を連続して返すエンジンで、1行ごとに出力すると、ログのファイルの容量の上限に短い時間で到達して、前の記録がなくなるためである
- 評価関数と定跡のファイルの確認は、プロセスの起動の前に、上限の時間（`EVAL_STAT_TIMEOUT`）を指定して実行する。起動の後に実行すると、応答しないボリュームで、起動したプロセスが、取り消しの処理を待つ間に残るためである
- 取り消された起動が、書き込みの失敗などの別の理由で失敗した場合も、取り消しとして返す。利用者が別の設定に変更した後に、前の設定の起動の失敗を表示しないためである
- 起動が完了したプロセスは、`processes` に登録した後に、`starting` から削除する（`src-tauri/src/engine/registry.rs` の `spawn_cancellable`）。逆の順序にすると、同時に実行した `shutdown_all` が、どちらの一覧にもないプロセスを検出できないで、プロセスが残るためである
- 応答を待つ送信側（`waiters`）は、状態機械に入力を渡す `step` の中で登録する（`src-tauri/src/engine/protocol.rs` の `answer`）。`step` の後で登録すると、同じ `step` で返る応答を受け取れないためである

## 次に実施する作業

### テストを作成する

フロントエンドのテストを作成するファイルは `src/entities/engine/model/__tests__/provider.test.tsx` である。reducer だけで検査できるテストは `src/entities/engine/model/__tests__/reducer.test.ts` に作成する。Rust のテストを作成するファイルは、`analyzer.rs` の `tests::starting` と、`coordinator.rs` の `endings` である。

「テストなし」の組み合わせのテストは、次の13件である。

- S1×E7: 「S1×E7: 起動中にプリセットの選択を解除すると、停止の結果で未起動になる」
- S2×E1、S3×E1、S4×E1、S5×E1（同じ値の設定が届く場合）: 「S2×E1: 停止の結果を待っている間に同じ設定を選択し直すと、停止の後に起動する」
- S2×E1、S3×E1、S4×E1、S5×E1（別の値の設定が届く場合）: 「S2×E1: 停止の結果を待っている間に別の設定を選択すると、新しい設定で起動する」
- S1×E8、S2×E8、S3×E8、S4×E8、S5×E8（E2 の停止が失敗する場合）: 「S2×E8: プリセットの選択を解除した停止が失敗しても、未起動になる」
- S2×E8、S5×E8（E3 の停止が失敗する場合）: 「S2×E8: 再起動の停止が失敗した場合は、未起動になった後に、新しい設定で起動する」
- S3×E8（E10 の停止が失敗する場合）: 「S3×E8: 起動を中止した停止が失敗しても、起動の失敗のままである」
- S1×E12、S1×E13、S2×E13、S4×E12、S4×E13、S5×E15、S0×E15、S1×E15、S3×E15、S4×E15（`reducer.test.ts`）: 「S1×E12: 遷移しない状態で届いた応答なしと遅れた応答は、状態を変更しない」
- P0×E17（`analyzer.rs`）: 「p0_e17_a_shutdown_without_an_engine_only_records_the_request」
- P0×E28、P1×E28、P4×E28（`coordinator.rs`）: 「p0_e28_an_engine_is_not_lent_while_absent_starting_or_unanswered」
- P1×E22、P2×E22（`coordinator.rs`）: 「p1_e22_a_stop_without_a_search_answers_stopped_at_once」
- P1×E25（`analyzer.rs`）: 「p1_e25_a_start_whose_write_stalls_fails_and_leaves_nothing」
- P4×E17（`coordinator.rs`）: 「p4_e17_shutting_down_an_unanswered_engine_kills_it_without_quit」
- P4×E24（`coordinator.rs`）: 「p4_e24_an_unanswered_engine_that_exits_is_reported_as_exited」。`EngineAnswered` の期待する動作は、「決定する」の P4×E24 を決定した後に追加する

S0×E9、S1×E9、S2×E9 のテストは、「決定する」の S0×E9、S1×E9、S2×E9 を決定した後に作成する。P2×E25 のテストは作成しない。`stop` の行は5バイトで、書き込みが停滞するのは、パイプのバッファに空きがない場合だけである。テスト用のエンジンで、バッファを空きがない状態にする書き込みは、その書き込みが先に停滞して、P3×E25 になる。

一部の分岐にテストがない組み合わせのテストは、次の9件である。

- S1×E1（同じ値の設定が届く場合）: 「S1×E1: 起動中に停止の結果を待っている間に同じ設定を選択し直すと、停止の後に起動する」
- S2×E7（E2 の停止の場合）: 「S2×E7: 起動済みでプリセットの選択を解除すると、停止の結果で未起動になる」
- S3×E2、S3×E7（E2 の停止の場合）: 「S3×E7: 起動の失敗でプリセットの選択を解除すると、停止の結果で未起動になる」
- S2×E15: 「S2×E15: 起動済みで reportUnreachable を呼び出すと、応答なしになって、理由が unwritable になる」
- S5×E2、S5×E7（E2 の停止の場合）: 「S5×E2: 応答なしでプリセットの選択を解除すると、停止を送って、未起動になる」
- S3×E9、S5×E9: 「S3×E9: 起動の失敗と応答なしで initialize を呼び出すと、同じ設定の起動を送る」
- E14（番号が古い停止の失敗、番号が古い `engine-answered`）: 「E14: 番号が古い停止の失敗と、番号が古い遅れた応答のイベントを破棄する」
- P3×E17（`bestmove` が返る場合。`coordinator.rs`）: 「p3_e17_shutting_down_during_a_search_parks_the_engine_after_its_bestmove」
- P4×E16、P4×E21、P4×E22（イベント。`coordinator.rs`）: 「p4_e21_an_unanswered_engine_is_reported_again_on_each_refused_request」

### 決定する

- S0×E9、S1×E9、S2×E9: 検討の拒否の通知のバーの「再起動」を押した場合の動作を決定する。`docs/spec/screens/analysis-pane.md` の「エラーの表示」は、このボタンを表示することだけを記載している。`docs/spec/features/engine-standardization.md` の「画面の文言」は、「再起動」を、エンジンを終了させて起動し直す操作と記載している。現在の動作は、S2 ではプロセスを終了させないで、同じプロセスで検討を開始し直すことである。S1 では進行中の起動を取り消して、起動し直す。S0 では何も実行しない。推奨する選択肢は、S2 では保持しているプロセスを終了させてから、新しいプロセスを起動することと、S0 と S1 ではこのボタンを表示しないことである。理由は、同じプロセスのままでは、拒否の原因がプロセスの状態にある場合に、解決しないためである。現在の `shutdown_engine` はプロセスをプールに待機させて、次の起動が同じプロセスを借りるので、フロントエンドの変更だけでは実現できない
- P4×E24: `stop` に `bestmove` を返していないプロセスが自分で終了した場合に、`EngineAnswered` を発行するかどうかを決定する。現在は、`unanswered` を偽にする処理が、遅れた `bestmove` とプロセスの終了を区別しないので、`EngineAnswered` と `EngineExited` の両方を発行する。`EngineAnswered` が先に届いた場合は、フロントエンドが S5 から S2 に遷移して、`isReady` が真になり、`EngineExited` が届くまでの間に、終了したプロセスに検討の開始を送る可能性がある。推奨する選択肢は、プロセスの終了では `EngineAnswered` を発行しないことである

### 画面で動作確認する

フロントエンドのテストは Tauri コマンドを置き換えていて、Rust のテストはテスト用のエンジンを使用しているので、次の組み合わせは、実際のエンジンで確認する。

- S0×E1、S1×E5、S2×E3、S2×E2: 実際のエンジンのプリセットを選択する。起動が完了した後に、プリセットのオプションの値を変更して保存する。その後に、プリセットの選択を解除する。期待する結果は、状態の語が「起動中…」「待機中」「起動中…」「待機中」「エンジンなし」の順に変わることである。状態の語は `docs/spec/screens/analysis-pane.md` の「状態の語」に記載している
- S1×E10: `isready` に `readyok` を返さないスクリプトを、エンジンとして登録したプリセットを選択して、30秒待つ。「起動を中止」を押す。期待する結果は、状態の語が「起動を中止しました」になり、スクリプトのプロセスが残らないことである（`docs/spec/features/engine-standardization.md` の「起動」の AC-59 と AC-5）
- S2×E11、S4×E9: 検討中に、エンジンのプロセスを OS のコマンドで終了させる。期待する結果は、状態の語が「エンジン終了」になり、「再起動」を押すと、「起動中…」の後に、盤の局面の探索を開始することである（`docs/spec/features/engine-standardization.md` の「エンジンの終了」の AC-12 と AC-14）
