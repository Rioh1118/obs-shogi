# コンポーネントの選択

コンポーネントは、入力または表示の種類で選択する。同じ種類に、別のコンポーネントを使用しない。

## 場面からコンポーネントを選択する表

| 場面                           | 使用するコンポーネント | 文書                  |
| ------------------------------ | ---------------------- | --------------------- |
| 2個から4個の選択肢から選択する | `segment`              | `segment.md`          |
| 5個以上の選択肢から選択する    | `Select`、`SSelect`    | 作成していない        |
| 数を入力する                   | `NumberField`          | `number-field.md`     |
| 文字を入力する                 | `TextInput`、`SInput`  | 作成していない        |
| ワークスペースの中のフォルダ   | `FolderField`          | `folder-field.md`     |
| 操作を実行する                 | `Button`               | `button.md`           |
| 項目の一覧を表示する           | 一覧の行               | `list-row.md`         |
| 設定の項目を並べる             | `SSection`、`SField`   | `settings-row.md`     |
| 失敗を、閉じるまで通知する     | `NoticeBand`           | `notice-band.md`      |
| 入力または確認を求める         | `Modal`                | `modal.md`            |
| 盤を見ながら作業する           | 右のパネル             | `side-panel.md`       |
| 項目の状態を1語で示す          | 状態のラベル           | `tag.md`              |
| 局面を小さい盤で示す           | `PositionPreviewPane`  | `position-preview.md` |
| キーの割り当てを示す           | `Key`                  | `key.md`              |
| 対局の残り時間を示す           | `StandClock`           | `clock.md`            |
| 評価値の変化を示す             | `TrendChart`           | `eval-chart.md`       |
| 処理の完了を待つ間に表示する   | `Spinner`              | `spinner.md`          |
| ペインの大きさを変更する       | `PaneSplitter`         | `pane-splitter.md`    |

- `segment` は、`src/index.scss` の mixin である。選択肢の数が増える可能性がある場合は、4個以下でも `Select` を使用する
- `Select` と `SSelect`、`TextInput` と `SInput` は、同じ種類の入力である。`S` で始まるコンポーネントは、設定のモーダルで使用する。高さ、枠線、背景の値は同じである
- パスを入力する場面では、入力欄と「選択…」のボタンを並べる。ファイルを選択するダイアログで選択できない場合も、入力できるようにするためである。ワークスペースの外のフォルダでは、場所の表示と「選択…」のボタンを使用する（`folder-field.md`）

## 並べるコンポーネントに共通する値

同じ行に並べるコンポーネントは、次の値をそろえる。基準は `Button` の値である。

- 高さ: sm は28px、md は32px、lg は40px。フォームの行は md にする
- 角丸: `radius.control`
- 枠線: `color.border.strong`。入力欄の背景は `color.surface.field`
- 文字: ボタンも入力欄も `font.size.body` にする。確定のボタンだけを `font.weight.strong` にする
- 無効の状態: 文字は `color.text.disabled`、枠線は `color.border.weak`
- フォーカス: `focus.ring.*` のリングを表示する。親の要素の端でリングが切れる場合は、外側のコンテナに表示する
- 不正な値の状態: 枠線は `color.feedback.danger.default`、文字は `color.feedback.danger.default`
- チェックボックス、ラジオボタン、スライダー: 選択した側は `color.commit.solid`、枠線は `color.border.strong`。ブラウザの既定の外観で表示しない
- 幅: ボタンは文字の幅にする。行の残りの幅は、入力欄に割り当てる
- アイコン: 1つのアイコンの集合だけを使用する（製品では `lucide-react`）。数を増減するボタンにもアイコンを使用して、文字で代用しない

## 文書の状態

- 次のコンポーネントの規則は、確定していない: `FolderField`、`Key`、`NumberField`、`StandClock`、`TrendChart`、`Spinner`、`PaneSplitter`。決定していない事柄は、それぞれの文書に記載している
- 実装の例（`implementations/react/`）があるのは、`Button` だけである。実装の例の値は確定していない
