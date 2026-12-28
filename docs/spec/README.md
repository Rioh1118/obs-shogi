# 仕様書

画面と機能について、現在の動作と、今後に満たす要件を記載する。読む人は画面を変更する開発者と AI である。

状態遷移表（`docs/state-transitions/`）は、状態とイベントの組み合わせを全部記載する表で、画面の説明を記載しない。Issue は実施すると決定した作業で、正しく動作している部分を記載しない。仕様書はこの2つが記載しない事柄を記載する。画面を開いた利用者が実行できる操作と、実行できない操作である。

## 文書の構成

- [navigation-map.md](navigation-map.md): 画面の全体の構成。ルート、モーダル、URL のパラメータを記載する
- `screens/`: 画面の仕様書。1つの画面の現在の動作を記載する
- `features/`: 機能の仕様書。1つの機能の受入条件と設計の判断を記載する。機能が複数の画面に関係する場合も、1つの仕様書に記載する

画面を追加した場合は、画面の仕様書を作成して、下の「画面の仕様書の一覧」に追加する。全部の画面に仕様書がある状態を維持する。

マージされていないブランチにだけある実装は、機能の仕様書の「今後の要件」に、ブランチの名前と内容を記載する。

## 仕様書を作成する手順

新しい機能の仕様と、標準に合わせる変更の仕様は、`/gl-kit-code:intake` から開始する。仕様書は `/gl-kit-code:spec-draft` で作成する。このリポジトリでは次の工程を追加する。

- 外部の規格、または他の実装に合わせる仕様は、`/survey` で調査する
- 画面の外観の方針は `obs-shogi-design-system` スキルで決定する
- 既存の画面の外観を作成し直す場合は、`/design-rework` を使用する
- 状態、非同期の処理、外部のプロセスがある仕様は、`/gl-kit-code:state-transition-table` で `docs/state-transitions/<slug>.md` を作成する。動作を決定できない組み合わせは、仕様書の「決定していない事柄」、または与件の一覧（作業フォルダの `intake.md`）の確認事項に記載する
- Issue は依頼者が `/spec-to-issues` を実行して作成する。Issue の番号はこのスキルが仕様書の該当する行に記載する

与件の一覧の内容を記録する場所は `docs/OPERATING-MODEL.md` の「記録する場所」に記載している。

`/gl-kit-code:spec-draft` が記載先にする節は、下の「機能の仕様書の構成」の節に対応させる。判断ログは「設計の判断」に、依頼者の回答がない確認事項は「決定していない事柄」に記載する。トレーサビリティマトリクスは仕様を作成している間だけ仕様書に記載して、実装を `main` にマージする PR で削除する。受入条件とテストの対応は、下の「受入条件」の規則に従って記載するので、トレーサビリティマトリクスがなくても確認できるためである。

### 試作

画面の構成と、コンポーネントの形式は、問いに回答する試作で決定する。試作を作成する前に、問いを1文で記載する。

- 外観を確認する問い: 実際の値を使用した HTML を作成する
- 状態の構成を確認する問い: ボタンで状態を変更できる HTML を作成する。状態を全部、画面に表示する
- 実際のデータで成立するかを確認する問い: 実際の入力（例: 実際のエンジンが報告するオプション）を使用した試作を作成する

コンポーネントの試作には状態を全部並べる。既定の状態、値を変更した状態、範囲の端の値、不正な値、無効、読み込み中、失敗である。並べた結果、不足していた状態は与件の一覧の確認事項に追加する。

試作は作業フォルダ（`.claude/plans/<slug>/`）に作成して、`docs/spec/` に保存しない。決定した内容は仕様書に記載する。仕様書と試作が一致しない場合は、仕様書を正とする。

## 画面の仕様書の一覧

### 常に表示する画面

- 起動の画面: [screens/boot.md](screens/boot.md)
- 作業画面: [screens/app-layout.md](screens/app-layout.md)
- ファイルツリー: [screens/file-tree.md](screens/file-tree.md)
- 盤: [screens/board.md](screens/board.md)
- 棋譜の指し手の一覧: [screens/kifu-stream.md](screens/kifu-stream.md)
- 検討のビュー: [screens/analysis-pane.md](screens/analysis-pane.md)
- 定跡のビュー: [screens/book-view.md](screens/book-view.md)

### モーダルとダイアログ

- 局面検索: [screens/position-search.md](screens/position-search.md)
- 棋譜検索: [screens/file-search.md](screens/file-search.md)
- 課題局面: [screens/study-positions.md](screens/study-positions.md)
- 棋譜の作成: [screens/create-file.md](screens/create-file.md)
- 設定: [screens/settings.md](screens/settings.md)
- プリセットを編集するダイアログ: [screens/engine-preset-dialog.md](screens/engine-preset-dialog.md)
- 画面に共通のダイアログと通知: [screens/system-dialogs.md](screens/system-dialogs.md)

棋譜の情報のダイアログ、対局を開始するモーダル、終局のモーダルには、画面の仕様書がない。機能の仕様書（[features/kifu-metadata.md](features/kifu-metadata.md) と [features/game-play.md](features/game-play.md)）に記載している。

モーダルを開く URL のパラメータの値は `docs/spec/navigation-map.md` の「モーダル」に記載している。

## 機能の仕様書の一覧

ファイルの名前の順に記載する。

- 定跡: [features/book.md](features/book.md)
- エンジンの設定と動作: [features/engine-standardization.md](features/engine-standardization.md)
- 評価関数のファイルと `eval_options.txt`: [features/eval-files.md](features/eval-files.md)
- 評価値の推移: [features/eval-view.md](features/eval-view.md)
- 対局: [features/game-play.md](features/game-play.md)
- キーの割り当て: [features/keybindings.md](features/keybindings.md)
- 棋譜の情報の編集: [features/kifu-metadata.md](features/kifu-metadata.md)
- 詰み探索: [features/mate-search.md](features/mate-search.md)
- 開始局面の作成: [features/position-edit.md](features/position-edit.md)
- 保存先のフォルダの入力欄: [features/save-folder.md](features/save-folder.md)。コンポーネントの仕様書である
- 設定のタブの構成: [features/settings-tabs.md](features/settings-tabs.md)
- 特殊な手: [features/special-moves.md](features/special-moves.md)
- 検討盤: [features/trial-board.md](features/trial-board.md)

## 画面の仕様書の構成

冒頭に、画面の目的を1〜2文で記載する。誰が、何のために開く画面であるかを記載する。コードの場所も記載する。

末尾には、次の3つの節をこの順序で配置する。後ろに他の節を追加しない。

1. 実装していない動作。全部の画面の仕様書に作成する。現在の実装が満たしていない条件は、この節に記載する
2. 今後の要件。決定している要件だけを記載する。該当する要件がない場合は作成しない
3. 決定していない事柄。該当する事柄がない場合は作成しない

存在しない動作を記載する節を末尾に集めると、読む人が実装している動作と実装していない動作を、位置で区別できる。後ろに節を追加すると、区別できなくなって、仕様書に記載していない動作を、実行できる動作と解釈される。

冒頭と末尾の間の節は画面に合わせて決定する。次の節から、画面に該当するものを、この順序で使用する。

1. 表示する条件、または、開く操作と閉じる操作
2. 画面の構成
3. 状態
4. 操作と結果
5. エラーの表示。エラーを表示しない場合は、表示しないと記載する
6. 設計の判断

画面に固有の節を追加してよい。追加してよいのは、画面が実際に分かれている単位の節だけである。タブがある画面はタブごとの節（`screens/settings.md`）、URL のパラメータの値で内容が変わるモーダルは値ごとの節（`screens/study-positions.md`）を作成している。1つの仕様書に目的が2つある場合は、仕様書を2つに分ける。

## 機能の仕様書の構成

冒頭に、機能の説明と、コードの場所を記載する。機能を実装する判断が `docs/PREMISES.md` の前提に依存している場合は、前提の見出しを記載する。親 Issue がある場合は、番号と題を1行で記載する。

節は次の名前から、機能に該当するものをこの順序で使用する。

1. 関係する画面。画面の仕様書へのリンクを記載する。コンポーネントの仕様書では「使用する場所」にする
2. 受入条件。受入条件を定義していない機能では「現在の動作」にして、ID がない項目で記載する
3. 設計の判断
4. 実装していない動作
5. 今後の要件
6. 決定していない事柄。仕様書の外で決定が必要な問いは `docs/OPEN-QUESTIONS.md` に記載して、見出しで参照する

受入条件は次の形式で記載する。

- 1つの条件を1行にして、ID を行の先頭に記載する（例:「- AC-F12: Escape キーは一覧だけを閉じて、モーダルを閉じない」）。条件を検査する TypeScript のテストは、名前に、この ID を記載する。名前に ID がないテスト（Rust の関数、ID を記載していない既存の TypeScript のテスト）は、条件の下の「テスト」の行に、ファイルのパスとテストの名前を記載する。ID はコメントに記載しない（コメントの規則は `CONTRIBUTING.md` にある）。どちらの記載もない条件は、節の冒頭に、ID を記載する
- 節の中は対象ごとの小見出しで分ける。条件を補足する動作と理由は、同じ小見出しの下に、ID がない項目として記載する
- 条件の文は1か所だけに記載する。現在の実装が満たしている条件は「受入条件」に、満たしていない条件は「実装していない動作」に、着手していない条件は「今後の要件」に記載する。1つの条件の一部だけを実装している場合は、条件を2行に分けて、実装していない部分を、同じ ID で「実装していない動作」または「今後の要件」に記載する
- 他の文書から条件を参照する場合は、条件の内容を記載する。ID は補足として記載する
- ID は1つの仕様書の中だけで一意である。2組の仕様書が、同じ ID を別の条件に使用している（`features/kifu-metadata.md` と `features/mate-search.md` の `AC-M`、`features/settings-tabs.md` と `features/trial-board.md` の `AC-T`）。ID を参照する場合は、仕様書のパスも記載する。既存の ID は変更しない。ID を記載しているテストがあるためである
- 新しい条件には、その仕様書の接頭辞と、使用していない番号の ID を付ける。新しい仕様書の接頭辞は、他の仕様書が使用していない文字にする

## 仕様書に記載する内容の規則

- 画面の仕様書に記載するパスと識別子は、存在するものだけにする。今後に作成するファイルの場所は、機能の仕様書の「今後の要件」に記載する
- 画面の文言はコードの文字列リテラルと同じ文字列で記載する。要約しない
- 「テストがある」「確認済みである」は、該当するファイルを開いて確認してから記載する。確認していない事柄は確認していないと記載する
- 件数は数えた値で記載する。「多い」「ほとんど」と記載しない
- 存在しないものは存在しないと記載する。復帰する操作がないこと、失敗を表示しないこと、テストがないことは、仕様書に記載する内容である
- 状態遷移表を仕様書に重複して記載しない。`docs/state-transitions/` にある表は参照する。状態遷移表がない画面だけ、仕様書の中に小さい表を記載する
- 実装の経緯を記載しない。変更の経緯は git の履歴と PR で確認できる
- 6週間以内に着手しない事柄は `docs/IDEAS.md` に記載して、機能の仕様書に記載しない

## 関係する文書

- `docs/state-transitions/`: 状態とイベントの組み合わせの表。仕様書の記載の根拠である
- `docs/state-transitions/failure-surfacing.md`: 失敗ごとの、通知の種類の割り当て
- `design-system/design_system/components/`: コンポーネントの外観の規則（例: ボタン、モーダル）
- `docs/decisions/`: 決定の記録（ADR）。作成する条件は `docs/rules/decisions.md` の「記録」に記載している
- `docs/PREMISES.md`: 機能を実装する判断と、実装しない判断が依存している前提
- `docs/OPEN-QUESTIONS.md`: 決定していない事柄
- `CONTEXT.md`: 用語。画面の表記と、コードの名前を記載している
