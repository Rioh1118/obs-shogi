# Button

画面で操作を実行するためのコンポーネントである。製品のコンポーネントは `src/shared/ui/Button/Button.tsx` である。

## 使用する場面と使用しない場面

- 使用する: 画面で操作を実行する場合
- 使用しない: 選択肢から1つを選択する場合は、`segment` または `Select` を使用する
- 使用しない: 別の画面に移動するだけの場合は、リンクを使用する。リンクの外観を、ボタンに似せない

## 役割

役割は、操作の内容で選択する。判断できない場合は `neutral` にする。

- `primary`: 画面の入力または選択を確定する。1つの画面に1つだけ配置する。背景は `color.commit.solid`、文字は `color.text.inverse`
- `accent`: 確定ではないが、次に実行する操作である。背景は表示しない。枠線と文字は `color.text.strong`
- `neutral`: 他の操作である。枠線は `color.border.strong`
- `danger`: 取り消せない操作を実行する。背景は `color.feedback.danger.solid`、文字は `color.text.inverse`

「もう一度読み込む」は、失敗の後に最初に実行する操作である場合は `accent`、同じ場所に他の `accent` のボタンがある場合は `neutral` にする（依頼者の決定、2026-10-31）。

## 大きさ

- `sm`（28px）、`md`（32px）、`lg`（40px）の3つである。フォームの行では `md` を使用する
- 文字は `font.size.aux` と `font.weight.strong` である。`lg` だけは `font.size.body` にする
- 角丸は `radius.control` である。影は使用しない

## 状態

- ポインタを重ねた状態: 背景がある役割では、文字とのコントラストが大きくなる方向に、背景の明るさを変更する。文字が白い場合は暗く、文字が暗い場合は明るくする（`*.solid-hover`）。コントラストが小さくなると、押す時点で文字が最も読みにくくなるためである。`accent` と `neutral` は、`color.background.hover` の背景を表示する
- 押している状態: 1回だけ押すボタンは、下に移動する。連続して押すボタン（数の増減、`segment`）は移動しない
- 無効の状態: 不透明度を0.45にする。色は変更しない
- 処理の完了を待っている状態: 語の左に `Spinner` と同じ円を表示する。半透明にしない。半透明にすると、無効の状態と区別できないためである
- 動きの時間は `duration.3` である

## アイコンだけのボタンの間隔

1列に並べる場合は、間隔を1つの値にそろえる。グループに分ける場合は、間隔を広げないで、間に線を1本表示する（依頼者の決定、2026-11-23）。

## アクセシビリティ

- 文字と背景のコントラスト比は4.5:1以上、枠線と背景のコントラスト比は3:1以上にする。`tokens/contrast-pairs.json` の組み合わせを `ds:check` が検査する
- `type` 属性は、フォームを送信する場合は `submit`、他の場合は `button` にする
- 処理の完了を待つ間にフォーカスを保持する必要がある場合は、`disabled` を使用しないで、`aria-disabled` と `aria-busy` を指定する
- 切り替えのボタンの名前は、状態によって変更しない。状態は `aria-pressed` で示す。既存の、視点と課題局面のボタン（製品の `src/widgets/analysis-pane/ui/PovButton.tsx` と `PositionTools.tsx`）は、この規則に従っていない

文言の規則は `content/voice-and-tone.md` に記載している。

## 実装の例

`implementations/react/Button/` に、`primary` と `secondary`（`neutral` に対応する）がある。値は確定していない。次の4つは、このファイルの規則と異なる。

- ポインタを重ねた状態を、下線で表示する
- 無効の状態の不透明度が0.6である
- `secondary` の枠線が `color.border.default` である
- 高さを指定していない

## 製品と一致していない箇所

製品の `primary` は、文字に、`color.text.inverse` ではなく、`color.background.sunken` の値を使用している（2026-12-28 の時点）。
