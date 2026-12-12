# 待ちの輪

状態：規則は仮（v0.3.11、decisions/0007）。製品は `src/shared/ui/Spinner.tsx`
トークン：`size.wait.inline`、`size.wait.area`、`size.wait.stroke`、`duration.loop.spin`、`duration.loop.calm`、`opacity.wait.floor`、`color.border.default`、`color.text.subtle`、`color.text.label`、`space.3`、`space.4`

## 用途

終わる見込みのある待ちを、回る輪1つと短い語（`読み込み中…`）で示す。何を待っているかは語が言い、輪は「止まっていない」ことだけを言う。

## 使わない場面

- すぐ終わる待ち → 何も出さない（`patterns/status-and-feedback.md` の「待ち」）
- 終わる見込みの無い待ち（相手の手番、キーの続き）→ 語だけ。回さない
- 失敗と長引いた理由の説明 → 知らせの帯の文
- 同じ待ちの2か所目 → 出さない。ボタンの中で回っているなら、領域には出さない

## 組み立て

太さ `size.wait.stroke` の輪に、回る弧を1つ。軌道は `color.border.default`、弧は文字の色（領域では `color.text.subtle`、ボタンの中はボタンの文字の色）。銅（`color.accent.*`）は使わない。

| 置き方 | 輪の大きさ | 語との並び |
| --- | --- | --- |
| ボタンの中 | `size.wait.inline` | 語の左。語はボタンの語を `〜中…` にしたもの（`保存中…`）。もう一度押すための語（「もう一度読み込む」）は変えず、輪だけを添える |
| 行の中 | `size.wait.inline` | 語の左、間は `space.3`。語の大きさは行の字に合わせる |
| 領域の真ん中 | `size.wait.area` | 語の上、間は `space.4` |

- 数は語の後ろに1つだけ添える。等幅の数字、3桁区切り、単位を続ける（`4,379局`）。色は `color.text.label`
- 回る周期は `duration.loop.spin`。どの置き方でも同じ
- 待っている間のボタンは確定の色のまま。半透明にしない（押せないのか待っているのか区別できなくなる）

## 動きを減らす設定

`prefers-reduced-motion: reduce` のときは回らず、弧の明るさだけが `duration.loop.calm` で往復する。いちばん暗い所は `opacity.wait.floor`。

## アクセシビリティ

- `role="status"` を持つのは語だけ。輪は `aria-hidden`。数は status の外に置き、数が変わるたびに読み上げさせない
- 輪は UI 部品の 3:1 を見る。弧と本文の背景は 8.47:1、盤の背景は 6.22:1。軌道は飾りで、意味を持たせない

## 文言

`content/voice-and-tone.md` の「待ち」。`<対象>を<動作>中…`。見出しや場所で対象が分かるなら動作だけ（`読み込み中…`）。

## 決まっていないこと

- 長引いたときの経過の秒数と「中止」、出すまでの待ち（閾値）
- 全体の数が分かる待ちで、進み具合を見せるか
