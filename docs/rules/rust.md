# Rust の規則

`docs/rules/common.md` の規則に追加する、Rust だけの規則である。`src-tauri/crates/` のクレートにも適用する。

「API」の節の規則は [Rust API Guidelines のチェックリスト](https://rust-lang.github.io/api-guidelines/checklist.html)を基にしている。`C-` で開始する名前はこのチェックリストの項目である。公開するライブラリ向けの項目（`C-METADATA`、`C-RELNOTES`、`C-STABLE`）と、マクロの節の項目は、このリポジトリがアプリであるので採用していない。マクロの規則はこのファイルの「マクロ」に記載している。`M-` で開始する名前は [Microsoft Pragmatic Rust Guidelines](https://microsoft.github.io/rust-guidelines/) の項目である。

規則の末尾の括弧は出典の項目と、違反を検出する自動検査である。

## API

- 大文字と小文字の使い分けと、語の順序を Rust の慣例に合わせる（`C-CASE`、`C-WORD-ORDER`。大文字と小文字は rustc が検査する）
- 変換のメソッドの名前は `as_`、`to_`、`into_` で開始する。値を取得するメソッドの名前に `get_` を付けない（`C-CONV`、`C-GETTER`）
- 型には実装できる共通のトレイトを実装する。公開する型には `Debug` を実装する（`C-COMMON-TRAITS`、`C-DEBUG`）
- `BookState`（`src-tauri/src/book/session.rs`）には `Default` を実装しない。`src-tauri/src/lib.rs` が再公開しているので、実装すると、クレートの外部から作成できるようになるためである
- 変換は `From` と `AsRef` で実装する。変換は、関係する型のうち最も具体的な型に定義する（`C-CONV-TRAITS`、`C-CONV-SPECIFIC`）
- エラーの型は意味が分かる型にして、`Error` を実装する。公開する API の失敗を `String` で返さない（`C-GOOD-ERR`）
- レシーバーが明確な関数は、メソッドにする。出力は引数ではなく戻り値で返す（`C-METHOD`、`C-NO-OUT`）
- 意味が異なる値は newtype で区別する。`bool` と `Option` の引数で意味を表さない（`C-NEWTYPE`、`C-CUSTOM-TYPE`）
- 引数を検証する。Tauri コマンドの引数は、フロントエンドが送る任意の値として扱う（`C-VALIDATE`）
- `Drop` の実装は失敗しない。ブロックする可能性がある処理には、明示的に呼び出す別のメソッドを用意する（`C-DTOR-FAIL`、`C-DTOR-BLOCK`）
- 構造体のフィールドは非公開を基本にする。不変条件がある型は特に非公開にする（`C-STRUCT-PRIVATE`、`C-NEWTYPE-HIDE`）
- 中間の結果を返して、呼び出し側が同じ計算をもう一度実行しなくてよいようにする（`C-INTERMEDIATE`）
- 失敗する条件とパニックする条件を、ドキュメントコメントに記載する（`C-FAILURE`）
- 型の主要な操作はその型の固有のメソッドとして定義する。トレイトの実装は固有のメソッドに転送する。トレイトを `use` しないと主要な操作を呼び出せない場合は、固有のメソッドに変更する（`M-ESSENTIAL-FN-INHERENT`）
- 公開する関数から、別の公開する関数を呼び出さない。共有する処理は非公開の関数に記載する。内部の呼び出し側だけが使用する引数がある `pub fn` は、分割する（matklad「Avoid Public Functions Calling Other Public Functions」）
- 同じエラーの変換を繰り返さない。変換を `From` に実装して、`?` 演算子で変換する。同じ `map_err` が2か所にある場合は、`From` にまとめる。文脈を追加する `map_err` は残す（`M-FROM-ERROR`）
- TypeScript が複製している型とイベントの名前を変更する場合は、TypeScript の宣言も同じ変更で修正する。一致しない場合の動作と、検査するテストは、`docs/rules/ts.md` の「型」に記載している

## メモリと所有権

- 所有権が不要な引数は借用する。`String` ではなく `&str`、`Vec<T>` ではなく `&[T]` にする（clippy が一部を検出する）
- 値を複製する場所は、呼び出し側が決定する。`clone` は理由を説明できる箇所だけで使用する。ループの中の `clone` は必要かどうかを確認する
- 上限のない蓄積を作成しない。キュー、キャッシュ、チャネルには、上限または破棄の規則がある
- 子プロセスを所有する値は1つにする。所有する値をドロップすると、子プロセスが終了する構造にする。`Arc` で所有者を増やさない
- 製品のコードで `unwrap`、`expect`、`panic!` を使用しない。不変条件を理由に使用する場合は、理由を記載する（`unwrap` は clippy の `unwrap_used` が検査する）。Tauri コマンドの中でパニックすると、アプリのプロセスも終了する
- `unsafe` には必要な理由と安全である条件を、`// SAFETY:` のコメントに記載する。`unsafe` を削除できる場合は、削除する
- 公開する関数のシグネチャに `Arc`、`Box`、`RefCell`、`MutexGuard` を記載しない。記載する場合は、共有がその関数の目的であることを、ドキュメントコメントで説明できること（`M-AVOID-WRAPPERS`）
- 借用の規則に合わせるためだけの `clone` がある場合は、構造体を分割できるかどうかを確認する。複数のフィールドを小さい型に分割できるかどうかを確認する。役割を表す名前を付けられない場合は、分割しない
- エンジンのプロセスを終了させた結果（`KillOutcome`）を破棄しない。記録しないと判断した場合は、理由をコメントではなくログに出力する（`src-tauri/tests/source_checks/kill_result_is_not_discarded.rs`）
- 子プロセスは `src-tauri/src/engine/child.rs` だけで作成する。他のファイルで作成すると、所有する値をドロップした場合に終了する構造を経由しない（`src-tauri/tests/source_checks/layering.rs` の `only_the_child_layer_spawns_processes`）

## コードの配置

- Tauri コマンドは各クレートの `commands` のレイヤーだけに配置する。`commands` より下のレイヤーの関数は `AppState` を受け取らない。例外を1つ許可すると、全部の Tauri コマンドの場所を説明できなくなり、`lib.rs` への登録の漏れを人が目で確認するしかなくなる（`src-tauri/tests/source_checks/layering.rs` が `AppState` の規則だけを検査する）
- `mod.rs` にはモジュールの宣言だけを記載する。`pub use` で再公開しない。再公開があると、レイヤーの名前を経由しないで項目を参照できて、`layering.rs` がその参照を依存として検出しない（`layering.rs` の `the_engine_root_only_declares_modules`。対象は `engine/` だけである）
- レイヤーとファイルは、決定する内容を1行で説明できること。クレートの外部に公開する `pub` の項目には、ドキュメントコメントを記載する。説明できない場合は、そのレイヤーまたはファイルは配置の都合だけで作成されている。`#![deny(missing_docs)]` はまだ設定していない（`layering.rs` の `LAYERS` の `decides`、ファイルの冒頭の `//!`、`scripts/check-rustdoc-warnings.sh`）
- 可視性は必要な最小の範囲にする。レイヤーの外部から使用しない項目は、`pub(crate)` または `pub(super)` にする。`LAYERS` が許可した依存と、実際に参照できる範囲を一致させる
- `src-tauri/src/search/` のモジュールは、`message` と `emit`、`types`、`position`、`store`、`read`、`announce`、`index`、`cache`、`project_manager` と `query_service`、`build`、`state`、`commands` の順に、前のモジュールだけを `use` する。`layering.rs` の対象は `engine/` だけなので、人が確認する
- `src-tauri/src/search/hits_golden.rs` は、テストだけのモジュールで、この順序の対象外である
- `src-tauri/src/book/` のモジュールは、`types`、`error`、`sfen`、`reader`、`yaneuraou_db` と `yaneuraou_ybb`、`formats`、`open`、`session`、`walk`、`commands` の順に、前のモジュールだけを `use` する（`error.rs` のテストは例外である）。`layering.rs` は `book/` の中の順序を検査しないので、人が確認する
- 2つ以上のクレートが使用するライブラリのバージョンは、`src-tauri/Cargo.toml` の `[workspace.dependencies]` だけで指定する。クレートごとに指定すると、バージョンが異なるクレートの間で、同じ名前の型が一致しなくなる
- エンジンに送るコマンドの要約（`cmd_summary`）は、`GuiCommand` の全部の列挙子を記載して、catch-all を使用しない。`oxshogi_usi` に列挙子が追加された場合に、値をそのままログに出力しないで、コンパイルの失敗にするためである
- `src-tauri/src/engine/` の、フロントエンドに渡す型は、`src-tauri/tests/source_checks/layering.rs` の `WIRE_SHAPE_FILES` のファイルだけに定義する。TypeScript の型と比較する箇所を限定するためである

## 性能

- 繰り返し実行される処理は、実行の回数と計算量を見積もる。棋譜の開始局面から局面を構築し直す処理と、計算量が要素の数の2乗になる処理を作成しない
- 非同期の関数の中で、同期の入出力を上限の時間なしで呼び出さない。`spawn_blocking` と `timeout` を使用する
- 同期の `#[command]` の中でファイルを開かない。同期の Tauri コマンドはメインスレッドで実行されるので、応答しないボリュームがあると、画面が応答しなくなる
- 測定しないで、コードを複雑にしない。処理を速くする変更には測定した値を記載する
- 途中で結果が決定する判定は、決定した時点で処理を終了する。「1つ以上あるか」を、全部の件数を数えて判定しない

## トレイトと抽象化

- トレイトは、実装を差し替える必要が実際にある場合に作成する。実装が1つだけの場合は作成しない。テストでの差し替えは実際の必要に含める。将来の差し替えの推測は含めない
- レイヤーの境界を越える具象の型への依存は、トレイトを使用して依存の方向を逆にする。境界を越える具象の型への依存がある場合だけ実行する。抽象化を目的にしない（`layering.rs`）
- 依存の方向を逆にするかどうかは、処理が正しいかどうかを外部から観測できるかどうかで判定する。観測できない場合は逆にする（例: 対局のイベントの送信先の `GameEventSink`）。逆にすると誤りがエラーにならなくなる境界は、具象の型への依存を残す（例: `EngineRegistry`。アプリの終了時に `shutdown_all` が全部のプロセスを終了できるように、テスト以外では `src-tauri/src/engine/state.rs` だけが作成する。トレイトにすると、別のレジストリを渡してもエラーにならないで、プロセスが残る）
- 具象の型のメソッドの大部分を複製するトレイトは、テストのためでも作成しない。実際の動作と異なる実装を、テストが選択できるようになるためである（例: `UsiProtocol`。探索と検討は `Arc<UsiProtocol>` に直接依存する）
- 静的ディスパッチを基本にする。`dyn` を使用するのは、異なる型の値を1つのコレクションに格納する場合と、型引数が上のレイヤーまで伝わる場合だけである。具象の型、ジェネリクス、`dyn` の順に選択する（`M-DI-HIERARCHY`）。対局の `GameEventSink` は、型引数が上のレイヤーまで伝わる場合に該当する
- トレイトは小さくして、呼び出し側が使用するメソッドだけを定義する。実装が空のメソッドがある場合は、トレイトを分割する
- トレイト境界は `impl` に記載して、データ構造には記載しない（`C-STRUCT-BOUNDS`）
- 判定の関数は入出力の具象の型ではなく、行、`BufRead`、`Write` を受け取る。トレイトを新しく追加する前に、この方法を使用できるかどうかを確認する（`M-IMPL-IO`）
- ジェネリックな公開する関数は、処理を少なくして、ジェネリックではない内部の関数をすぐに呼び出す（matklad「Inline In Rust」）。読む人が処理の本体を1回だけ読めばよい
- `LAYERS` の `forbids` から外部クレートを削除する変更は、レイヤーの境界を越える具象の型への依存を追加する判断である。PR に理由を記載する
- `types` のレイヤーにトレイトを定義しない。トレイトは、そのトレイトを呼び出すレイヤーが使用するレイヤーに配置する。`types` は全部のレイヤーが使用できるので、どのレイヤーの約束であるかが分からなくなるためである（`src-tauri/tests/source_checks/layering.rs` の `the_types_layer_declares_no_trait`）

## 並行性

- ロックを保持している間に、`await`、入出力、チャネルへの送信、別のロックの取得、外部から渡された関数またはトレイトオブジェクトの呼び出しを実行しない。全部の `lock()` について、ロックを保持している間の処理を確認する（clippy が一部を検出する）
- 2つ以上のロックを取得する順序を、コードの全体で統一する。順序をドキュメントコメントに記載する
- 受信側がなくなった場合に、送信側がブロックしない。チャネルを終了する方法を決定している
- 外部のプロセスが終了したことを、待機している処理に必ず伝える。プロセスが終了した場合に、全部の待機が終了する
- 一緒に整合している必要があるデータは、1つのロックで保護する。同じ操作で2つのロックを続けて取得している場合は、1つの型にまとめる案を先に確認する（Effective Rust の項目17）
- `tokio::time::timeout` の内側の `Result` を検査する。検査を免除する一覧（`src-tauri/tests/source_checks/timeout_result.rs` の `EXEMPT`）に追加できるのは、`timeout` の内側の処理が `Result` を返さない呼び出しだけである。一覧には行番号ではなく、待機する対象の式の文字列を記載する
- 時間切れのエラーの目印（`TIMED_OUT`）は `EngineError::Timeout(` の実引数に記載する。変数に代入してから渡すと、目印を含んでいても、テストが失敗する（`src-tauri/tests/source_checks/timeout_marker.rs`）
- モジュールの境界を越えるタイムアウトの値の関係は、`src-tauri/tests/engine_timeouts.rs` の式で定義する。文書とコメントに、値の関係を文で記載しない
- 状態を確認した結果で状態を変更する処理は、確認から変更までの間、同じロックを保持する。間でロックを解放すると、他の処理が状態を変更して、確認した状態と異なる状態に対して変更を実行するためである（例: `src-tauri/src/engine/analysis/analyzer.rs` の `publish` と `open_session`）

## OS によって異なるコード

- テスト用のエンジン（`registry::script`）を使用するテストには `#[cfg(unix)]` を付ける。付ける対象は、テストのモジュール、テストの関数、または `use` の行である。テスト用のエンジンは `sh` で動作するので、付けないと、macOS の検証には合格して、CI の Windows のテストだけでコンパイルが失敗する（`src-tauri/tests/source_checks/script_engine_is_unix_only.rs`）
- テストのモジュールに付ける `#[cfg(unix)]` は `#[cfg(all(test, unix))]` にまとめないで、`#[cfg(test)]` の前の行に記載する。ソースコードを検査するテストの共通の関数が、`#[cfg(test)]` の行で、テストのコードの開始位置を判定するためである。まとめた記載をテストは検出しない。既存のコードの一部は、まとめた記載になっている
- リリースビルドの `src-tauri/src/main.rs` は Windows の subsystem を指定する。エンジンを起動するコード（`src-tauri/src/engine/child.rs`）は `CREATE_NO_WINDOW` を設定する。設定しないと、配布したアプリの起動とエンジンの起動のたびに、コンソールのウィンドウが表示される（`src/__tests__/windowsConsole.test.ts`）
- CI の Windows のジョブは、Rust のテストの一部だけを実行する。対象は、`fs` のクレートの全部のテストと、他のクレートの、名前に `windows` または `plain_spelling` を含むテストである。全部のテストには Unix だけで合格するテストがあり、Windows で失敗しても修正する対象にならないためである
- `fs` 以外のクレートの、Windows だけでコンパイルするテストは、名前に `windows` を含むモジュールまたは関数に配置する（`src/__tests__/windowsTests.test.ts` が検査する）
- CI の macOS のジョブは、Rust の全部のテストを実行する。APFS のファイル名の扱い、FSEvents、`/private/var` のパスは、macOS だけで確認できるためである

## マクロ

- マクロは関数とジェネリクスで実装できない場合だけ使用する。宣言から一覧を生成するマクロは使用できる（`M-MACRO-LAST-RESORT`）
- マクロの中に制御フローを隠蔽しない。マクロで項目の形式とシグネチャを変更しない。マクロの中に `?` または `return` がある場合は、関数に変更する（`M-MACROS-DONT-LIE`）
