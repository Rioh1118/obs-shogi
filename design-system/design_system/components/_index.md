# コンポーネント選定索引

「こういう場面ではどれを使うか」を引く表。部品を選ぶときに最初に読む。各部品の詳細は同じフォルダの `<名前>.md`。

状態：v0.3。仕切りを足した（decisions/0010）。製品の規則（旧 `docs/spec/design-language.md` §5、2026-11-08）に、D2（decisions/0005）の一覧の行・設定の行・知らせの帯・モーダル・札・区切りボタン・局面の見本を足した。打つ欄の文書はまだ無い。

**部品は入力の種類で決める。同じ種類を別の部品にしない。**

| 場面 | 使う部品 | 使い分けの条件 | 使わない部品 | 詳細 |
| --- | --- | --- | --- | --- |
| 2〜4の択一 | 区切りボタン | 全部見えて1回で変えられる | 選択、ラジオの縦並び | [segment.md](segment.md) |
| 5つ以上の択一 | 選択 | 選択肢が多い・増える | 区切りボタン | 未作成 |
| 数 | 数の欄と増減 | 範囲と段階が決まるなら、つまみを欄の下に足す。**欄が正** | つまみだけ | [number-field.md](number-field.md) |
| 文字 | 文字の欄 | — | — | 未作成 |
| パス | 文字の欄と「選択…」のボタン | 選べなくても打てる | ボタンだけ | 未作成 |
| ワークスペースの中のフォルダ | フォルダの欄 | 打って絞り込み、一覧に無い探し方は「選択…」 | 全部を平らに並べた選択 | [folder-field.md](folder-field.md) |
| 操作を実行する | Button | 役割で選ぶ（確定・進める・中立・危険） | リンクの見た目のボタン | [button.md](button.md) |
| 同じ種類のものを並べる | 一覧の行 | 増える・送るもの | カードの列 | [list-row.md](list-row.md) |
| 設定の話題 | 設定の行 | 数の決まったもの | 枠で囲んだ箱 | [settings-row.md](settings-row.md) |
| 残る知らせ | 知らせの帯 | 失敗と、消えない警告 | 右下に浮く箱 | [notice-band.md](notice-band.md) |
| 1つのことを済ませる | モーダル | 作業をいったん止める | 画面の中の箱 | [modal.md](modal.md) |
| 状態を1語で添える | 札 | 適用中、直す必要 | 丸い枠のバッジ | [tag.md](tag.md) |
| 局面を見せる | 局面の見本 | 駒を動かさない | 枠で囲んだ小さい盤 | [position-preview.md](position-preview.md) |
| キーボードのキーを見せる | キー | 一覧や表に割り当てを並べる | 文の中のキー、押せるもの | [key.md](key.md) |
| 対局の残り時間を見せる | 時計 | 対局が走っている間だけ | 盤の枠の中の欄 | [clock.md](clock.md) |
| 1局の評価値の動きを見せる | 評価値のグラフ | 棋譜に残った値。点を押すと盤が移る | 曲線で滑らかにした線、検討の候補手 | [eval-chart.md](eval-chart.md) |
| 終わる見込みのある待ちを見せる | 待ちの輪 | 読み込み・保存・起動など。語を添える | 進み具合の棒、語だけの「…」、2か所で回す | [spinner.md](spinner.md) |
| ペインの幅や高さを利用者が変える | 仕切り | 線で区切った2つのペインの境界。最小と最大は画面が決める | 大きさを変えるつまみの記号、端まで引いて閉じる動き | [pane-splitter.md](pane-splitter.md) |

## 並ぶ部品の共通の基準

**同じ行に並ぶ部品は、別の高さや枠を持たない。** 値は Button に揃える。

| 項目 | 基準 |
| --- | --- |
| 高さ | sm 28px / md 32px / lg 40px。**フォームの行は md** |
| 角丸 | `radius.control` |
| 枠 | `color.border.strong`（3:1）。打つ欄の背景は `color.surface.field` |
| 文字 | 押すものは `font.size.aux` の `font.weight.strong`。打つ欄は `font.size.body` の `font.weight.regular` |
| 無効 | 不透明度を下げるだけ（0.45）。色を変えない |
| フォーカス | 固定のリング（`focus.ring.*`）。枠の中で切れる部品は外側のコンテナに出す |
| 不正 | 枠は `color.feedback.danger.default`、文字は `color.feedback.danger.text` |
| つまみ・チェック・ラジオ | 満たした側は `color.commit.solid`（砂）、枠は `color.border.strong`。ブラウザ既定のまま出さない |
| 幅 | 押すものは文字の幅。**行の余りを押すもので埋めない。** 余りは入力欄が受け持つ（利用者、2026-10-31） |
| 記号 | アイコンの集合1つ（製品では `lucide-react`）。増減も記号で、文字で代用しない |

## 収録している部品

| 部品 | 状態 | 文書 | 見本実装 |
| --- | --- | --- | --- |
| Button | 規則は基準線、見本の値は仮 | [button.md](button.md) | `implementations/react/Button/` |
| 一覧の行 | 規則は確定 | [list-row.md](list-row.md) | 無し（製品の部品） |
| 設定の行 | 規則は確定 | [settings-row.md](settings-row.md) | 無し（製品の部品） |
| 知らせの帯 | 規則は確定 | [notice-band.md](notice-band.md) | 無し（製品の部品） |
| モーダル | 規則は確定 | [modal.md](modal.md) | 無し（製品の部品） |
| 札 | 規則は確定 | [tag.md](tag.md) | 無し（製品の部品） |
| キー | 規則は仮 | [key.md](key.md) | 無し（製品の部品） |
| 数の欄と増減 | 規則は仮 | [number-field.md](number-field.md) | 無し（製品の部品） |
| 時計 | 規則は仮 | [clock.md](clock.md) | 無し（製品の部品） |
| 評価値のグラフ | 規則は仮 | [eval-chart.md](eval-chart.md) | 無し（製品の部品） |
| 待ちの輪 | 規則は仮 | [spinner.md](spinner.md) | 無し（製品の部品） |
| 仕切り | 規則は仮 | [pane-splitter.md](pane-splitter.md) | 無し（製品の部品） |
