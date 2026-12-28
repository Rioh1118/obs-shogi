# TypeScript と React の規則

`docs/rules/common.md` の規則に追加する、TypeScript と React だけの規則である。レイヤーの依存の方向は `CLAUDE.md` に、SCSS の規則は `CONTRIBUTING.md` に記載している。

規則の末尾の括弧は違反を検出する自動検査である。

## 型

- 発生しない状態を型で表現できないようにする。プロパティの組み合わせではなく、判別可能なユニオン型を使用する
- 意味が異なる値は型で区別する。文字列の型のままで渡さない。要求した値と観測した値のように、混同すると不具合になる値は、別の型にする
- `as` で型エラーを抑止しない。外部から受け取る値は境界で検査する。`as` が必要な場合は、型または検査を見直す
- falsy になる正常な値と `null` を同じプロパティに格納しない。`0` または `""` が正常な値であるプロパティを、`if (x)` で判定しない。`Color.Black` は `0` である（`src/__tests__/componentShape.test.ts` が手番の色だけを検査する）
- Tauri コマンドとイベントで受け渡す型は、Rust の型と一致させる。Rust の型に、フィールドと列挙子の名前を camelCase に変換する属性（`rename_all = "camelCase"`）があることと、値を保持する列挙子がある列挙型に `tag` の属性があることは、`src-tauri/tests/source_checks/serde_naming.rs` が検査する。TypeScript の型との一致は検査しない。Tauri コマンドの呼び出しは `entities/*/api/` だけに記載する
- export するのは使用する箇所がある項目だけにする。使用していない export を残さない（knip）
- Rust の型とイベントの名前を複製した TypeScript の宣言は、Rust の宣言と同じ変更で修正する。一致しない場合は、どちらのコンパイラもエラーを報告しないで、プロパティが `undefined` になる、イベントが届かない、または画面の関数で例外が発生する（名前に `Wire` を含むテストと、`src/__tests__/engineEventNames.test.ts` が、テストに列挙した型とイベントだけを検査する。型またはイベントを追加した場合は、テストにも追加する）
- `AnalysisSessionId` への `as` によるキャストは、Rust から値を受け取る `src/entities/analysis/api/tauri.ts` だけに記載する。セッションの識別子と SFEN はどちらも `string` で、同じスコープにあるので、キャストできると、取り違えた値が型検査に合格する（`src/__tests__/analysisSessionId.test.ts`）
- 評価関数、定跡、検討の固定値の USI のオプションの名前（`EvalDir`、`BookFile`、`USI_OwnBook` など）を、TypeScript の文字列とプロパティの名前に記載しない。TypeScript はパスだけを渡す。名前は Rust（`src-tauri/src/engine/binding.rs`）が、エンジンの情報のオプションの定義から決定する。エンジンが定義していない名前を送らないためである（`src/__tests__/usiNamesStayInRust.test.ts`）
- アプリが開く外部の URL は、`OFFICIAL_SITE_PAGES` のキーで選択する。URL の文字列を引数で受け取らない。開くことができるページを、権限の範囲よりも狭い一覧に限定するためである
- Rust のエラーの種類は `readKindedFailure` で取得する。種類の一覧は `satisfies Record<K, true>` で記載して、ユニオン型に追加した値の記載漏れを、型検査で検出する。定義していない種類は `unknown` にして、別の種類の案内を表示しない
- 通知の型 `Notification` は、DOM のグローバルの型と同じ名前である。import を忘れた場合も、型検査に合格する場合がある。`@/shared/lib/notification/types` から import する
- `src-tauri/tests/source_checks/serde_naming.rs` の `EXEMPT` に追加できるのは、保存するファイルの形式と、フロントエンドに渡さない型だけである。保存するファイルのプロパティの名前を変更すると、利用者の既存のファイルを読み取れなくなるためである
- スライスの `index.ts` から export するのは、スライスの外に使用する箇所がある名前だけにする。使用しない名前を公開すると、`src/__tests__/sliceBarrels.test.ts` の制約の対象が増えて、スライスの内部を変更しにくくなるためである（`src/__tests__/barrelConsumers.test.ts`。`export *` は検査しない）
- 型の一致のテストは Vitest に配置する。`npm run verify` は、`.rs` を変更したコミットと、TypeScript を変更したコミットの両方で実行される。`cargo test` は、TypeScript だけを変更したコミットでは実行されない。どのテストも、Rust の値が TypeScript の宣言にあることを検査する。TypeScript だけにある値を検出するのは、一部のテスト（例: `src/__tests__/analysisCandidateWire.test.ts`）だけである。これらのテストは、フィールドごとの `rename` を反映しない。`r#gen` のように `rename` を指定したフィールドは、テストに個別に追加する（例: `src/__tests__/searchWire.test.ts` の `RAW_IDENTIFIER_FIELDS`）
- `src-tauri/capabilities/` の opener の権限は、使用する関数の分だけにする。`openPath` の権限は、呼び出すコードと同じ変更で追加する。`src/__tests__/openerCapability.test.ts` が検査するのは、権限の識別子と、許可する URL の値だけで、Tauri が許可を判定した結果は検査しない

## 状態の配置

- 状態はその状態を読み取るコンポーネントに最も近い、共通の親に配置する。他の値から計算できる値は状態にしない
- 画面のコンポーネントよりも長く存続する必要がある値を、`useRef` または widget に配置しない。ビューを再作成すると値が失われる場合は、配置が誤っている
- 状態の遷移は reducer または状態機械にまとめる。3つ以上の状態が関係する場合は、表で記載できる構造にする
- 同じ値を2か所で保持しない。複製を保持する場合は、どのコードがどの時点で同期するかを説明できること
- Context は、値が変化する頻度で分割する。関係のない値の更新で子のコンポーネントを再レンダーしない
- `src/entities` の Context の型に、読み取る箇所がないプロパティを残さない。テストの `AWAITING_READER` に登録できるのは、読み取る箇所を追加する時期が決定しているプロパティだけである。登録するときは理由を記載する（`src/__tests__/contextReaders.test.ts`）
- 設定（`app.json`）の読み書きは、`useAppConfig` の関数だけで実行する。`src/entities/app-config/index.ts` は、`loadConfig` と `saveConfig` を公開しない。Context を経由しないで保存すると、画面が使用する `config` が更新されないためである

## React

- レンダー中に ref または外部の値に書き込まない。レンダーを純粋に保つ
- `useEffect` は外部のシステムとの同期だけに使用する。イベントの処理と、他の値から計算できる値の計算を、エフェクトに記載しない
- 非同期の処理が完了したときに、古い結果を使用しない。世代の番号、キャンセル、結果を渡す先の検査のどれかを実装している
- `key` は要素の同一性を表す値にする。配列の添字を使用しない。並べ替えと削除の後に、状態が別の要素に対応しない
- コンポーネントは表示とロジックを分離する。判定は `lib/` の純関数に記載する。判定をコンポーネントなしでテストできる
- 共通のコンポーネントには `shared/ui` のコンポーネントを使用する。同じ役割のコンポーネントを2つ作成しない
- 繰り返しレンダーされるコンポーネントは、再計算される範囲を説明できるようにする。メモ化は測定した後に追加する
- 返す値を初回のレンダーで固定するフック（`useResultFlush`）は、早期の return より前に、`useRef` と、依存する値が全部安定している `useCallback` だけを記載する。他の宣言は読み取った値が初回の値のままになる。同じ方法を使用するフックは、テストの `FROZEN` に登録する（`src/entities/analysis/model/__tests__/frozenHookShape.check.test.ts`）
- 通知を追加するエフェクトの依存配列に、レンダーのたびに変わる関数とオブジェクトを指定しない。利用者が閉じた通知が、再び表示されるためである。通知のボタンが呼び出す関数は、ref に格納する
- `react-hooks` の規則は、警告ではなくエラーにする。依存配列の記載が不足すると、`useCallback` が古い値を参照し続けるためである。警告では `npm run verify` が成功する

## コンポーネントの構造

読む人は JSX から画面の構造を推測する。

- JSX のツリーから、画面の要素の親子の関係が分かるようにする。画面で内側に表示する要素は、JSX でも内側に記載する。子のコンポーネントの内部に記載する場合は、コンポーネントの名前から位置が分かること
- 内容が1つのコンポーネントは、`children` で受け取る。対象は内容を囲むだけのコンポーネントである
- 位置が決まっている領域が2つ以上ある場合は、名前を付けた props で受け取る。例: `GameBoard` の `topLeft`。コンポーネントが保持する値を内容に渡す場合だけ、関数で受け取る。例: `renderChild`
- コンポーネントが読み取らないで子のコンポーネントに渡すだけの props が、2階層続いた場合は、`children` を使用して解消する。Context はその後に選択する。Context は、離れた位置の複数のコンポーネントが同じ値を読み取る場合に使用する
- コンポーネントは1文で説明できる役割で分割する。行数を理由に分割しない。呼び出し側が1つだけで、受け取った props を読み取らないで返すだけのコンポーネントは、呼び出し側に戻す
- 分岐、state、エフェクトの数を、読んで理解できる範囲にする。エフェクトが3つ、state が5つ、分岐が20になった場合は、構造を確認する。発生しない組み合わせがある場合は、ユニオン型または reducer にする
- 共通のコンポーネントは、呼び出し側が2つ存在してから作成する。フラグで表示を切り替えて、1つのコンポーネントを複数の用途に使用しない。表示を切り替えるフラグが2つ以上ある場合は、コンポーネントを分割するか、呼び出し側に戻す（`docs/rules/common.md` の「共通化」の、引数と分岐が増えた共通の関数の規則と同じである）
- データの取得、状態、レンダーを1つのコンポーネントに混在させない。取得は `api/`、状態は `model/`、レンダーは `ui/` に記載する。コンポーネントの役割の説明が「と」で連結される場合は、分割する
- 表示する内容と配置を分離する。配置するコンポーネントは内容の種類に依存しない。呼び出し側の JSX だけで内容が分かること
- コンポーネントの中でコンポーネントを定義しない。親が再レンダーされるたびに別のコンポーネントになり、子の state が破棄される（`componentShape.test.ts`）
- `src/app/providers/gates/` には、上位の値を下位の provider にプロパティで渡すコンポーネントを配置する。`src/app/providers/bridges/` には、2つのスライスをエフェクトで接続して、`null` を返すコンポーネントを配置する。`entities` のスライスが、同じレイヤーのスライスを直接インポートしないようにするためである

## DOM

- JSX に文字列で記載する `id` は、コンポーネントごとの接頭辞と kebab-case で作成して、`src/` の中で重複させない。棋譜を作成するモーダルは2つのタブを同時にマウントするので、`id` が重複すると、ラベルを押したときに、表示していないタブの入力欄にフォーカスが移動する（`src/__tests__/formElementIds.test.ts`）
- `document` と `window` に `mousedown` のリスナーを登録しない。`pointerdown` のリスナーを登録する。Tauri のスクリプト（`drag.js`）が、`data-tauri-drag-region` の要素の上で発生した `mousedown` の伝播を停止するので、その要素の上では、後から登録したリスナーが呼び出されない（`src/__tests__/noDocumentMousedown.test.ts`）
- クリップボードに書き込む処理は `copyText` を使用する。`navigator.clipboard` が拒否された場合は、非推奨の `document.execCommand("copy")` を使用する。選択範囲をコピーする他の手段がないためである
- `role="alert"` と `aria-live` の要素は、内容がない間も DOM に配置する。内容と同時に追加すると、スクリーンリーダーが読み上げない場合がある。`role="alert"` の要素には文だけを含めて、ボタンを含めない。ボタンの文字列が変わるたびに、全文を読み上げ直すためである。既存の `Notice`（`src/shared/ui/notification/Notice.tsx`）と、失敗した場合だけ要素を追加するコンポーネント（例: `StudyPositionSaveModal`）は、この規則に従っていない
- 数の入力欄は `NumberField` を使用する。`type="number"` は使用しない。数として解釈できない入力を、ブラウザが空文字列として渡すので、入力がない状態と区別できないためである。既存の4か所（`src/features/settings/ui/engine-preset-dialog/sections/AnalysisSection.tsx`）は、この規則に従っていない
- モーダルは `Modal` を使用する。`Modal` は、Tab キーのフォーカスをモーダルの中に保持する。Safari の設定によって、Tab キーはボタンを移動先にしないので、先頭と末尾に、フォーカスを受け取って反対の端に渡す要素（`data-focus-guard`）を配置している。モーダルの中で表示しない要素には、`hidden` 属性を指定する。`Modal` は、`hidden` 属性がある要素を移動先から除外する。`checkVisibility()` では判定しない。判断した時点の記録では、happy-dom が `hidden` 属性がある要素にも真を返すので、テストで検査できないためである
- モーダルの中で Escape キーを処理するコンポーネントは、処理した場合だけ `preventDefault` を呼び出す。`stopPropagation` は使用しない。`Modal` は、`document` のバブリングの段階で Escape キーを処理する。キャプチャの段階で処理すると、中のコンポーネントより先に、モーダルが閉じるためである
- 入力欄の値は、文字列のままで state に保持して、送信の直前に1か所で数に変換する。入力のイベントの中で変換すると、入力の途中の文字列が `NaN` になる。`NaN` は JSON で `null` になるので、Rust が値を読み取れない（`src/__tests__/formValueParsing.test.ts`）
- スクロールを `behavior: "smooth"` で実行する場合は、`prefers-reduced-motion` の設定を確認する。SCSS に `scroll-behavior: smooth` を記載しない。設定を確認する場所を TypeScript だけにするためである（`src/__tests__/smoothScrollMotion.test.ts`）

## 棋譜と将棋のライブラリ

- `KifuPlayer` を作成する呼び出し、移動する呼び出し、観測する呼び出しは `src/entities/kifu/lib` だけに記載する。`goto` に渡す値の正規化、観測した値の作成、棋譜を複製するかどうかの判断を、1か所で決定するためである（`src/__tests__/playerAccess.test.ts`）
- `oxshogi` を import してよいのは `src/entities/kifu/`、`src/entities/game/`、`src/shared/lib/shogi/` だけである。将棋のライブラリを交換するときに、値を作成するコードだけを変更すればよいようにするためである。テストの `ALLOWED` の1件は既知の違反である。`ALLOWED` に追加しない（`src/__tests__/shogiLibraryImports.test.ts`）
- 先手と後手の記号は `src/shared/lib/turn.ts` の定数を使用する。他のファイルに文字で記載しない。記号の文字だけではどちらの側の記号であるかを読み取れないので、記載する箇所が増えると取り違える（`src/__tests__/turnGlyphLiterals.test.ts`）
- 課題局面に保存する SFEN の形式を変更する場合は、テストの SFEN を修正する前に、保存済みの `study_positions.json` を読み込めることと、同じ局面が同じキーになることを確認する（`src/features/study-position-save/__tests__/studyPositionSfen.check.test.tsx`）
- 手番の語（「先手」「先手番」「☗ 先手番」）は、`src/shared/lib/turn.ts` の関数で取得する。記号と語を呼び出し側で連結すると、空白の有無が画面ごとに異なるためである
- `{ ...cursor, tesuu: 値 }` のように、`tesuuPointer` を記載しないスプレッドは、`src/__tests__/cursorConstruction.test.ts` が検出しない

## 記載の形式

同じ内容を1つの形式で記載する。どの規則も、既存のコードで数が多い形式を選択した。`type` は、数が多いことに加えて、下に記載した理由でも選択した。default export は統一しない。統一すると、全体の import の行を変更することになるためである。

- コンポーネントは `function` で宣言する。`memo` で囲む場合も、`memo(function Name() {})` にする（`componentShape.test.ts`）
- オブジェクトの型は `type` で定義する。ユニオン型と交差型を、同じキーワードで記載できるためである。`interface` は、`declare` の中で既存の宣言に追加する場合だけ使用する。typescript-eslint の初期設定とは逆である（`componentShape.test.ts`）
- React の型は名前で import する。`import type { ReactNode } from "react"` と記載して、`React.ReactNode` と記載しない（`componentShape.test.ts`）
- コンポーネントの本体は次の順序で記載する。コンポーネントの外部から取得する値、state と ref、他の値から計算する値、イベントハンドラ、エフェクト、早期の return、JSX。宣言が、先に記載する必要がある宣言に依存する場合は、依存を優先する。フックの呼び出しの順序を変更しない規則は、React の規則である（`componentShape.test.ts` が一部を検査する）
- イベントハンドラは、1文の場合は JSX の中に記載する。2文以上の場合は、`handle` と動詞を連結した名前を付けて、JSX の外部に記載する。props の `onX` と、動詞の名前の関数は、別の関数で囲まないで渡す（`componentShape.test.ts` が一部を検査する）
- 条件付きレンダーは、一方だけを表示する場合は `&&`、両方を表示する場合は三項演算子で記載する。`&&` の左辺が `0` または `""` になる場合は、真偽値に変換する（`componentShape.test.ts` が一部を検査する）
- ファイルの内容は、import、型、定数、補助の関数、コンポーネントの順序で記載する。上から読んだときに、使用する箇所よりも前に定義がある（`componentShape.test.ts` が一部を検査する）
- `ref` は props で受け取る。React 19 では `forwardRef` は不要である（`componentShape.test.ts`）
- props は関数の引数で分割代入して受け取る。全体を子のコンポーネントに渡す場合だけ、`props` の名前で受け取る
- 空の場合と失敗の場合を先に return して、主要な処理をネストしない。1文の `if` は `if (x) return y;` のように1行で記載する
- `.scss` の import は import の最後に記載する。既存の import の順序を変更すると、CSS の順序が変わるので、動作を変更する可能性がある変更として扱う
- `AsyncResult` を返す関数は、返す値の型を宣言に記載して、他の関数と重複しない名前にする。`src/__tests__/asyncResultUse.test.ts` は、宣言に `AsyncResult` がある関数の名前で、戻り値を使用しない呼び出しを検出するためである
- スライスの中のファイルは、そのスライスの `index.ts` を import しない。`index.ts` の export を1つ追加しただけで、循環する import になるためである。lint が検査する
- `eslint.config.ts` は、ESLint と typescript-eslint の recommended にない規則を列挙して有効にする。import の `default` と `namespace` の規則は、CommonJS のパッケージ（`postcss-scss`）を誤って検出するので、有効にしない。JSX の属性の重複、定義していないコンポーネント、存在しない import は、型検査が検出する
- 同じレイヤーの別のスライスを import してよいのは、`src/__tests__/crossSliceImports.ts` の `CROSS_SLICE_INVENTORY` に登録した組だけである。2つのスライスが互いを import しない。`widgets` の組は登録しない。lint は SCSS を検査しないので、SCSS が上のレイヤーを `@use` しないことは、`src/__tests__/crossSliceImports.test.ts` が検査する
- スライスの `index.ts` が公開するモジュールを、スライスの外から直接 import しない。`index.ts` から import する（`src/__tests__/sliceBarrels.test.ts` が検査する。`vi.mock` のパスは対象外である）
- `AsyncResult` と `AnalysisStartOutcome` を返す関数の戻り値を使用する。使用しない場合は、呼び出しに `// async-result-ignored: <理由>` を記載する。戻り値を使用しないと、失敗が利用者に表示されないためである（`src/__tests__/asyncResultUse.test.ts`）

## テスト

- テストは動作を検査する。実装の詳細を固定しない。リファクタリングで失敗するテストを作成しない
- `vi.mock` が返す値は実際のモジュールの型に合わせる。`satisfies typeof import("…")` を使用する（`src/__tests__/viMockShape.test.ts`）
- ソースコードを検査するテストには、読み取った件数の下限を設定する。読み取った件数が0件の場合に、合格しない。下限は実際の件数より十分に小さい値にする（`src/__tests__/scanFloors.test.ts`）
- 変更の前後の値が一致することだけではなく、値そのものを検査する。両方が同じ誤りになった場合にも合格するテストを作成しない
- 検討の待機時間を短縮する関数（`shortenWaits`）は、テストだけが呼び出す。製品のコードが呼び出すと、盤に表示する局面を移動したときに検討の開始を間引く時間が短縮されて、連続した操作のたびに、エンジンに検討の開始を送る（`src/__tests__/testWaits.test.ts`）
- コンポーネントまたはフックをレンダーするテストは、`afterEach(cleanup)` を記載する。Vitest の設定に、テストの後に自動でアンマウントする処理がないためである
- 処理の時間の上限を検査するテストの上限は、測定値ではなく、誤った実装だけが超える値にする。所要時間は、実行する環境で数倍変わるためである。同期の処理が終了しない場合は、Vitest のタイムアウトで中断されないので、テストは失敗を報告しないで停止する（`src/entities/game/lib/__tests__/outcomeCost.test.ts`）。合法手の生成を内側で呼び出す他の判定の関数にも、同じ形式のテストを作成できる
- 非同期の処理の途中で、古いクロージャの値を参照する不具合を検査するテストは、操作を同期の `act` で実行して、結果の `Promise` を `act` の外で待つ。`await act` で実行すると、処理の途中に、アプリでは発生しないレンダーが発生して、不具合があっても合格するためである（`src/entities/file-tree/model/__tests__/staleClosure.test.tsx`）
