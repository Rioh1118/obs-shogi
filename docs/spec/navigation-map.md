# 画面の構成と URL

画面の全体の構成を記載する。対象のコードは、`src/app/routing/`、`src/pages/AppModalLayer.tsx`、`src/shared/lib/router/useURLParams.ts` である。画面ごとの動作は `docs/spec/screens/` の仕様書に記載している。

## ルート

ルートは2つである（`src/app/routing/AppRouter.tsx`）。

- `/`: `BootRoute` を表示する。設定の読み込みの状態で、表示する画面を決定する（`docs/spec/screens/boot.md`）
- `/app`: `AppLayout` を表示する。`AppLayout` は `RuntimeShell` の中にある。`RuntimeShell` は、ワークスペースが設定されていることを確認して（`RequireRootDir`）、作業画面の provider（`RuntimeProviders`）とタイトルバーを配置する
  - `/app` を開いた場合は、`/app/panel/filetree` に置き換える
  - `/app/panel/filetree`: サイドバーにファイルツリーを表示する。サイドバーに表示するパネルは、ファイルツリーだけである。パスを `panel/` の下にしているのは、パネルを追加できるようにするためである

盤、棋譜ペイン、ドックには、ルートがない。`AppLayout` が常に表示する。棋譜を開いていない間は、サイドバーを除く領域に `WelcomeScreen` を表示する（`useGamePosition` の `hasKifu` で判定する）。アプリの状態とイベントの組み合わせは `docs/state-transitions/app.md` に記載している。

開いている棋譜と、棋譜の中の位置は、URL に保持しない。開いている棋譜は、ファイルツリーの状態（`activeKifuPath`）が保持する。棋譜の中の位置は、`entities/game` の `state.cursor` が保持する。

## モーダル

`AppModalLayer` は、10個のモーダルとダイアログのコンポーネントを、開いているかどうかに関係なく、常にマウントする。それぞれのコンポーネントが、開く条件を判定して、閉じている間は何も描画しない。そのため、コンポーネントの中の状態は、閉じても残る。残さない状態を破棄する方法は、コンポーネントごとに異なる。

- 内容のコンポーネントを、開いている間だけマウントする: 設定、棋譜の作成、課題局面からの棋譜の作成、棋譜検索、対局の開始
- 開いた時点で、入力欄の値を設定し直す: 棋譜の情報
- 内容のコンポーネントを、開いている間と、`returnTo` がそのモーダルを指す間だけマウントする: 課題局面の一覧。他のモーダルを開いて戻るまで、絞り込みの条件と選択を残すためである

10個の内訳は次のとおりである。

- URL の `modal=` で開くモーダル: 7個。値は `ModalType` が定義する
  - `settings`: 設定（`docs/spec/screens/settings.md`）
  - `create-file`: 棋譜の作成（`docs/spec/screens/create-file.md`）
  - `study-positions`: 課題局面の一覧（`docs/spec/screens/study-positions.md`）
  - `sfen-kifu-create`: 課題局面からの棋譜の作成（`docs/spec/screens/create-file.md`）
  - `file-search`: 棋譜検索（`docs/spec/screens/file-search.md`）
  - `kifu-header`: 棋譜の情報（`docs/spec/features/kifu-metadata.md`）
  - `game-start`: 対局の開始（`docs/spec/features/game-play.md`）
- ファイルツリーの状態で開くダイアログ: 2個。同じ名前がある場合のダイアログ（`conflict`）と、棋譜を開けなかった場合のダイアログ（`kifuError`）である（`docs/spec/screens/system-dialogs.md`）
- 対局の状態で開くモーダル: 1個。終局のモーダル（`GameOverModal`）である

次の2つは、`AppModalLayer` の外にある。

- `modal` の通知: URL と状態のどちらでも開かない。通知を追加すると開く。同時に表示するのは1つだけである（`docs/spec/screens/system-dialogs.md`）
- プリセットを編集するパネル: 設定の「エンジン」のタブの中に開く。URL の値がないので、URL からは開けない（`docs/spec/screens/engine-preset-dialog.md`）

URL で開くモーダルを追加する場合は、`ModalType` に値を追加する。モーダルを開く操作を追加した場合は、そのモーダルの仕様書の、開く操作を記載した節に追加する。

- `AppModalLayer` に追加するコンポーネントは、閉じている間に要素を描画しない。描画すると、作業画面のグリッドの行を使用して、作業画面が表示されなくなる
- モーダルのエラーバウンダリの `resetKeys` には、`location.key` と、URL で開かないダイアログの状態（`conflict`、`kifuError`）を指定する。URL で開かないダイアログを追加した場合は、その状態も指定する。指定しないと、エラーが発生した後に、全部のモーダルを開けなくなる
- モーダルのコンポーネントは、`params.modal === "<値>"` の形式で、開く条件を判定する。`src/__tests__/modalTypes.test.ts` が、この形式で、値ごとの表示する箇所を検索する

## パネル

`WorkspacePanels` は、作業画面の右の列に表示するパネルを、`app-layout__main` の中に表示する。パネルは2個で、モーダルと同じ `modal=` で開く。`modal=` の値は1つなので、パネルとモーダルを同時に表示しない。モーダルを開くと、パネルを閉じる。

- `position-search`: 局面検索（`docs/spec/screens/position-search.md`）。開いている間も、盤と、作業画面の操作に割り当てたキーを使用できる
- `study-position-save`: 課題局面の保存と編集（`docs/spec/screens/study-positions.md`）。入力した内容を失わないように、開いている間、作業画面、サイドバー、タイトルバーを操作できない。`HoldableRegion` が領域を `inert` にして、`SidePanel` の `holdsWorkspace` が、キーとタイトルバーの操作を無効にする

## URL のパラメータ

`URLParams` が定義するパラメータは次の7つである。

- `modal`: 開いているモーダルまたはパネル。値は `ModalType` である
- `tab`: 設定のモーダルのタブ（`engine`、`display`、`keybindings`、`workspace`、`update`）と、棋譜の作成のモーダルのタブ（`create`、`import`）。値は `TabType` である
- `dir`: 棋譜の作成のモーダルの、保存先のフォルダ
- `sfen`: 局面検索と、課題局面からの棋譜の作成が使用する局面
- `returnTo`: モーダルを閉じたときに開くモーダル。値は `ModalType` である
- `pov`: 盤の向き。値は `gote` だけである。値がない場合は、先手を手前に表示する
- `dock`: ドックで表示しているビュー。値は `analysis`、`book`、`play`、`trend` である（`DockViewType`）

パラメータの変更は次のとおりに動作する。

- モーダルを開く操作（`openModal`）は、履歴に項目を追加する。モーダルを閉じる操作（`closeModal`）と、その他のパラメータの変更（`updateParams`）は、現在の履歴の項目を置き換える
- `closeModal` は、`modal`、`dir`、`tab`、`sfen`、`returnTo` を削除する。`pov` と `dock` は残す
- 設定のモーダルのタブの一覧（`src/features/settings/model/tabs.ts` の `TABS`）に、`TabType` にない値を記載すると、型エラーになる
- `updateParams`、`openModal`、`closeModal` を、1つの処理の中で続けて呼び出さない。どの関数も、同じレンダーの `searchParams` から新しい URL を計算するので、2回目の呼び出しが1回目の変更を上書きする。複数のパラメータは、1回の呼び出しで変更する（`src/__tests__/urlTransitionOnce.test.ts`）

### `returnTo`

課題局面の一覧から、課題局面からの棋譜の作成を開く場合は、`returnTo=study-positions` を付ける。

- `closeModal` は、`returnTo` がある場合に、`returnTo` のモーダルを開く
- 結果を確定して閉じる場合（例: 局面検索でヒットを開く）は、`closeModal({ skipReturn: true })` を呼び出して、`returnTo` のモーダルを開かないで閉じる

### 盤の向きの初期化

盤に表示している棋譜が別の棋譜に変わった場合は、`pov` を初期化する（`useResetOrientationOnKifuChange`）。状態とイベントの組み合わせは `docs/state-transitions/board-orientation.md` に記載している。

- 判定には、盤に表示している棋譜のパス（`loadedAbsPath`）と、盤に表示する棋譜を読み込んだ時点と、棋譜を閉じた時点で1つ進む番号（`boardSeq`）を使用する。2つの両方が変わった場合だけ、別の棋譜に変わったと判定する。名前の変更と移動では、パスだけが変わるので、初期化しない
- 初期化の後の値は次のとおりである（`recordStartPov`）。対局の記録先の棋譜で、人が指す側が1つの場合は、人が指す側を手前に表示する。後手の場合は `gote` にして、先手の場合は `pov` を削除する。対局の記録先の棋譜で、人が指す側が1つではない場合は、`pov` を変更しない。その他の棋譜では `pov` を削除する

## 実装していない動作

- 棋譜の中の位置を、URL から復元できない。位置を表すパラメータがない
- プリセットを編集するパネルは、ページを再読み込みすると閉じる。URL の値がないためである
- 12個のコンポーネントを常にマウントするので、閉じている間も、コンポーネントのフックが実行される。閉じている間に処理を実行しないことは、それぞれのコンポーネントが判定する
