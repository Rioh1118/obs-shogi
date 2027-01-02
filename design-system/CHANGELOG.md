# 変更の履歴

このデザインシステムの変更を、バージョンごとに記載する。0.3.14 までの項目は、このファイルの git の履歴にある。

## 記載の規則

- 見出しは `## [<バージョン>] - <YYYY-MM-DD>` にする。バージョンは `package.json` の `version` と一致させる
- 項目は「追加」「変更」「削除」「修正」に分ける。文書だけの変更には「文書のみ」と記載する
- 項目には、変更したトークンまたは文書の名前と、変更の理由を記載する
- バージョンを増やす規則は `CLAUDE.md` に記載している

## [0.5.2] - 2027-01-03

### 変更

- `content/glossary.md`（文書のみ）: 「コメント」を追加して、「付箋」と「ノート」を使わない語にした。同じ画面の要素に3つの名前があり、どれを指すかが分からないためである。依頼者が、「コメント」に統一すると決定した
- `content/voice-and-tone.md`（文書のみ）: 製品から「失敗しました」を削除したので、一致していない箇所の一覧から削除した

## [0.5.1] - 2027-01-01

### 変更

- `components/modal.md`（文書のみ）: `variant="page"` の戻るボタンに、戻る先の画面の名前を表示して、見出しの行の高さの全体を押せるようにした。矢印だけの 24×24px のボタンは小さくて、戻りにくかったためである。0.4.1 で文字を削除した理由（見出しと1つの文のように読める）は、「に戻る」を表示しないことと、縦の線で区切ることで解決する。依頼者が、画面の画像で選択した

## [0.5.0] - 2026-12-31

依頼者が、明朝体の見出しが調和していないと指摘して、画面の画像で案を選択した。理由は `decisions/0012-one-typeface.md` に記載している。

### 変更

- 見出しの書体を、本文と同じ `font.family.sans` にした。画面、ビュー、モーダルの見出しは `font.size.section`、最初に実行する設定を案内する画面の題は `font.size.title` にした
- `font.size.section`、`font.size.title`、`font.size.display` の用途の説明。値は変更していない
- `principles.md` の原則12と Do、`brief.md`、`components/modal.md`、`components/side-panel.md`

### 削除

- `font.family.heading`

## [0.4.1] - 2026-12-31

### 変更

- `components/modal.md`（文書のみ）: `variant="page"` の上端の戻る操作を、矢印のボタンだけにした。戻る操作の文字と見出しが、1つの文のように続けて読めたためである
- `components/position-preview.md`、`brief.md`（文書のみ）: `PositionBoard` の駒台を、盤の上下から、盤の左右の、駒1枚の幅の駒台に変更した。木の画像を、全部の画面の駒台に使用することを記載した。理由は `decisions/README.md` の「駒台は、全部の画面で木の画像の面にする」に記載している

## [0.4.0] - 2026-12-30

依頼者が選択した見た目（「盤を主役にする」）に合わせて、値と規則を変更した。理由は `decisions/0011-board-as-the-only-bright-surface.md` に記載している。

### 変更

- 色の全部の値。背景を1色にした
- `font.family.*`: 本文と数字を Lato と OS の日本語の書体、見出しを明朝体、棋譜のテキストを等幅の日本語の書体にした
- `space.*`: 2px ごとの12段階から、4、8、12、16、24、32、48px の7段階にした。同じ番号の値が変わっている
- `radius.control`、`radius.surface`: 2px から 3px にした
- `shadow.overlay`: 位置とぼかしを小さくした
- `principles.md` の原則1、4、7、9。原則12と13を追加した
- `brief.md` の、主な色の色相、検討のビューの外観、盤と駒台の画像についての決定（依頼者の承認）

### 追加

- `color.text.disabled`、`color.surface.veil`、`font.lineHeight.section`、`font.lineHeight.title`、`font.lineHeight.display`、`button.color.text.danger`、`button.color.border.danger`
- 右のパネルの規則（`components/side-panel.md`）
- `components/notice-band.md`: 1件だけを表示する規則、幅が狭い場合の配置、自動で閉じる通知。`components/modal.md`: 確認のダイアログの文とフォーカス

### 削除

- `color.background` の `sunken`、`canvas`、`stage`、`now`、`dock`、`dock-strip`、`color.surface.overlay`、`color.text` の `faint`、`strong`、`label`、`accent`、`on-solid`、`color.accent` の `solid`、`solid-hover`、`bright`、`color.border.default`、`color.feedback` の `info`、`warning`、`fatal`、`danger` の `surface`、`solid`、`solid-hover`、`text`
- `font.size` の `hint`、`aux`、`lead`、`hero`、`font.weight` の `medium`、`title`、`font.family.label`
- `radius` の番号の段階と `radius.modal`、`shadow` の `panel`、`press`、`control`、`control-press`

## [0.3.16] - 2026-12-28

### 変更（文書のみ）

- 全部の文書と、トークンの `$description` を、`CONTEXT.md` の用語で新しく作成した。規則とトークンの値は変更していない
- `decisions/`、`explorations/`、`references/` の文書を整理した。採用しなかった案の理由は `decisions/README.md` にまとめた

## [0.3.15] - 2026-12-20

### 追加

- `PaneSplitter` の規則（`components/pane-splitter.md`）を追加した。利用者が、サイドバーの幅とドックの高さを変更できるようにするためである
