---
version: alpha
name: ObsShogi
description: ObsShogi のデザインシステム。値は design_system/tokens/ から生成している。
colors:
  background-sunken: "#12181a"
  background-default: "#171e20"
  background-canvas: "#1f282b"
  background-stage: "#2c3639"
  background-hover: "#1e2729"
  background-selected: "#29353a"
  background-now: "#b07c55"
  background-dock: "#1b2325"
  background-dock-strip: "#161c1e"
  surface-raised: "#2a3336"
  surface-field: "#12181a"
  surface-overlay: "#12181a"
  text-default: "#d8dbd3"
  text-subtle: "#b5b9b0"
  text-faint: "#959c96"
  text-inverse: "#0b0e0e"
  text-accent: "#c8a07c"
  text-on-solid: "#ffffff"
  text-strong: "#efe8dc"
  text-label: "#a6aba4"
  accent-default: "#b07c55"
  accent-solid: "#8f6347"
  accent-solid-hover: "#865a3f"
  accent-bright: "#c79263"
  commit-solid: "#d8dbd3"
  commit-solid-hover: "#e9e7dd"
  border-weak: "#273033"
  border-default: "#3a474c"
  border-strong: "#6f7d83"
  chart-sente: "#efe8dc"
  chart-gote: "#8fa5b4"
  feedback-info-default: "#8fa5b4"
  feedback-info-surface: "#1a2124"
  feedback-warning-default: "#d0a066"
  feedback-warning-surface: "#21201a"
  feedback-danger-default: "#b5645c"
  feedback-danger-surface: "#221d1d"
  feedback-danger-solid: "#b96d66"
  feedback-danger-solid-hover: "#c3817b"
  feedback-danger-text: "#d08f87"
  feedback-fatal-default: "#8c4a44"
  feedback-fatal-surface: "#201a1b"
  feedback-fatal-text: "#c18580"
  primary: "{colors.commit-solid}"
  focus-ring: "#c8a07c"
typography:
  body:
    fontFamily: system-ui, Hiragino Sans, Yu Gothic, Noto Sans JP, sans-serif
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.5
  hint:
    fontFamily: system-ui, Hiragino Sans, Yu Gothic, Noto Sans JP, sans-serif
    fontSize: 11px
    fontWeight: 400
    lineHeight: 1.5
  aux:
    fontFamily: system-ui, Hiragino Sans, Yu Gothic, Noto Sans JP, sans-serif
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.5
  section:
    fontFamily: system-ui, Hiragino Sans, Yu Gothic, Noto Sans JP, sans-serif
    fontSize: 16px
    fontWeight: 600
    lineHeight: 1.5
  title:
    fontFamily: system-ui, Hiragino Sans, Yu Gothic, Noto Sans JP, sans-serif
    fontSize: 18px
    fontWeight: 700
    lineHeight: 1.5
rounded:
  "0": 0px
  "1": 2px
  "2": 4px
  "3": 6px
  "4": 8px
  "5": 10px
  "6": 12px
  "7": 14px
  "8": 16px
  "9": 18px
  pill: 999px
  row: 0px
  control: 2px
  surface: 2px
  modal: 3px
spacing:
  "1": 2px
  "2": 4px
  "3": 6px
  "4": 8px
  "5": 10px
  "6": 12px
  "7": 14px
  "8": 16px
  "9": 18px
  "10": 20px
  "11": 22px
  "12": 24px
components:
  button-primary:
    backgroundColor: "{colors.commit-solid}"
    textColor: "{colors.text-inverse}"
    rounded: "{rounded.control}"
    padding: 6px 12px
    typography: "{typography.aux}"
  button-secondary:
    backgroundColor: "{colors.background-default}"
    textColor: "{colors.text-default}"
    rounded: "{rounded.control}"
    padding: 6px 12px
    typography: "{typography.body}"
---

<!-- 生成したファイルである。手作業で編集しない。design_system/tokens/ の JSON と principles.md を変更して、npm run ds:build で生成し直す。 -->

# ObsShogi Design System

## Overview

緑系の黒い背景、砂色の文字、銅色のアクセントで構成する。盤、駒台、駒は実物の画像で、トークンの対象に含めない。

### 1. 盤、駒台、駒の画像を、画面の中で最も目立たせる

盤、駒台、駒は、実物の画像で表示する。他の要素は、暗い背景、砂色の文字（`color.text.default`）、銅色（`color.accent.default`）で構成して、素材の質感を表現しない。色を変更する場合は、盤と駒台の画像の上と横に表示して、色を決定する。

例: ペインの背景に木目と和柄を使用しない。盤を単色で描画しない。

### 2. 正確に、次の操作が分かるように、短く伝える

画面の文と表示は、対局の記録係と同じ性格にする。優先する順序は、発生した事柄を正確に伝えること、次に実行できる操作を示すこと、短くすることである。

例: 失敗を表示しなければ画面は簡潔になるが、発生した事柄が分からなくなるので、失敗を表示する。利用者が実行できる操作がある場合は、同じ場所にボタンを表示する。

### 3. 成功を表示しないで、失敗だけを表示する

処理が成功したことは表示しない。まれに発生する失敗のために、常に表示する行を追加しない。失敗した場合だけ、既存の場所の語とボタンを変更する。

例: 棋譜の読み込みが成功した場合は、何も表示しない。失敗して、利用者が実行できる操作がある場合は、通知のバーと状態の語で表示する。

### 4. 値を比較する領域は、行の間隔を小さくして、位置をそろえる

1行に1項目を表示する。表は、列の位置をそろえる。数字は、文字の幅をそろえて、値が変わっても位置が変わらないようにする。基準にする画面は、検討のビューの候補手の表である。

例: 評価値、深さ、ノード数は、桁の位置をそろえる。候補手の順序が変わる場合に、行が移動するアニメーションを使用しない。

### 5. 動きは、利用者の操作への応答だけに使用する

動きを使用するのは、押す、開く、選択する操作への応答である。繰り返す動きは、処理の完了を待つ間の表示だけに使用する。

例: 検討中であることは、点滅ではなく、語と、増加する経過時間で表示する。

### 6. コンポーネントは、入力の種類で決定する

同じ種類の入力には、全部の画面で同じコンポーネントを使用する。同じ行に並べるコンポーネントは、高さと枠線をそろえる。選択した項目と、盤に表示している局面に対応する行は、別の外観にする（`patterns/selection.md`）。

例: 2個から4個の選択肢には `segment`、5個以上の選択肢には `Select` を使用する。画面ごとに、選択の外観を作成しない。

### 7. ペインは同じ背景色にして、線で区切る

サイドバーと棋譜ペインの本文の背景は、`color.background.default` の1色にする。背景色の違いで、ペインを区別しない。次の3つの領域だけは、別の背景色にする。

- 盤と駒台の周囲（`color.background.stage`）: 本文の背景より明るい緑系の色で、木の画像を目立たせる
- ドック（`color.background.dock`）: 本文は、他のペインの本文より少し明るくする。見出しは `color.background.dock-strip` にする。依頼者が、この外観を選択した
- タイトルバー、棋譜ペインの見出し、手の移動の操作（`color.background.sunken`）: 本文の背景より暗くする

例: 新しいペインを追加する場合は、背景色を追加しないで、`color.border.weak` の線で区切る。

### 8. 現在の余白と大きさは、意図した値として扱う

「大きい」「小さい」という評価だけで、変更しない。変更してよいのは、同じ役割のコンポーネントの値が異なる場合と、内容が収まらない場合、または操作できない場合である。依頼者が画面を指定して違和感を伝えた場合は、この原則を適用しないで、その画面を確認する。

例: スクロールバーを表示しないことは意図した外観なので、不具合として扱わない。

- スクロールバーを表示するのは、続きがあることを、下端を薄くする表示で示していないモーダルと領域だけである。製品のテスト（`src/__tests__/scssScrollbars.test.ts`）の `MAY_SHOW_SCROLLBAR` が、ファイルを列挙している

### 9. 盤の大きさを先に決定する

盤の大きさを決定した後に、残りの領域に棋譜ペインとドックを配置する。ボタンと通知のために、盤を小さくしない。

例: 手の移動の操作は、盤の下ではなく、棋譜ペインの下に配置する。通知のバーを表示する場合は、ドックを低くする。利用者がドックの高さを変更した後の動作は、`docs/spec/screens/app-layout.md` の「ペインの大きさ」に記載している。

### 10. 枠線で囲むのは、入力欄、ボタン、メニュー、モーダルだけにする

内容をまとめる領域についての規則である。`Key` のような小さい要素と、ポップオーバーには適用しない。内容をまとめる場合は、見出し、行、線を使用する。枠線で囲んだ領域の中に、枠線で囲んだ領域を配置しない。

例: 設定の1つの項目は、見出しと行で表示する。角丸の枠線、または背景のグラデーションで囲まない。

### 11. 長い内容、空の状態、失敗、小さいウィンドウで確認してから、画面に追加する

フィクスチャで、この4つの状態を撮影して、表示の不具合がないことを確認する（`npm run ds:screens`）。長い名前は、折り返すか、末尾を省略する。長い文は、折り返す。件数が増える一覧は、一覧の中でスクロールして、周囲の要素を移動しない。

例: プリセットが14件ある場合も、詰み探索の設定の位置を変更しない。通知のバーは2件まで表示して、残りは件数で表示する。

## Colors

色は、用途を示す名前（semantic のトークン）だけを使用する。`primary` は、確定のボタンの背景の色（`commit-solid`）である。テーマは1つである。

| 名前 | 用途 |
| --- | --- |
| `background-sunken` | 本文の背景より暗い背景。タイトルバー、棋譜ペインの見出し、手の移動の操作に使用する |
| `background-default` | 本文の背景。サイドバー、棋譜ペイン、設定に使用して、境界は線で区切る |
| `background-canvas` | 本文の背景より明るい背景。表示しているタブに使用する |
| `background-stage` | 盤と駒台の周囲の背景。木の画像を目立たせるために、本文の背景より明るい緑系の色にする。依頼者が4つの案から選択した |
| `background-hover` | ポインタを重ねた行の背景 |
| `background-selected` | 選択した項目（ファイル、設定のタブ、適用中のプリセット）の背景。銅色は使用しない |
| `background-now` | 現在の局面の行（現在の指し手、最善手）の背景。左端の銅色の線と一緒に使用する |
| `background-dock` | ドックの背景。他のペインより少し明るい。依頼者が選択した |
| `background-dock-strip` | ドックの見出しの背景 |
| `surface-raised` | 暗い背景より明るい背景。現在は操作できないことを示す。通知の種類は示さない |
| `surface-field` | 入力欄の背景。color.border.strong の枠線と一緒に使用する |
| `surface-overlay` | グラフの値の説明の背景。半透明なので、文字とのコントラスト比は自動検査で計算できない |
| `text-default` | 本文の文字 |
| `text-subtle` | 説明と、名前の補足の文字 |
| `text-faint` | 無効の項目と、範囲の注記の文字。コントラスト比が4.5:1より小さくなるので、color.background.selected と color.background.stage の上では使用しない |
| `text-inverse` | 明るい背景（確定のボタン、取り消せない操作のボタン）の上の文字 |
| `text-accent` | 暗い背景の上の、銅色の文字。手番の表示に使用する |
| `text-on-solid` | color.accent.solid の背景の上の、白い文字 |
| `text-strong` | 見出し、現在の局面の行、値の文字 |
| `text-label` | 表の見出しと、数の補足の文字 |
| `accent-default` | 現在の局面の行と最善手の行の左端の線、表示しているタブの下線 |
| `accent-solid` | 白い文字の背景に使用する銅色 |
| `accent-solid-hover` | color.accent.solid の背景に、ポインタを重ねた状態。文字が白いので、暗くする |
| `accent-bright` | 適用中であることを示す点 |
| `commit-solid` | 確定のボタンの背景。暗い文字を使用する |
| `commit-solid-hover` | 確定のボタンに、ポインタを重ねた状態の背景。文字が暗いので、明るくする |
| `border-weak` | ペインの境界と、行の区切りの線。不透明にする |
| `border-default` | 表の見出しの下の線と、モーダルとメニューの枠線 |
| `border-strong` | 入力欄とボタンの枠線。本文の背景とのコントラスト比を3:1以上にする |
| `chart-sente` | 先手の指し手の評価値の線と点 |
| `chart-gote` | 後手の指し手の評価値の線と点。color.feedback.info.default と同じ値だが、用途が異なるので、名前を分ける |
| `feedback-info-default` | 情報の通知。操作は必要ない |
| `feedback-info-surface` | 情報の通知の背景。不透明にする |
| `feedback-warning-default` | 警告。同じ操作をもう一度実行すると復旧できる |
| `feedback-warning-surface` | 警告の背景。不透明にする |
| `feedback-danger-default` | 失敗。別の操作が必要である。取り消せない操作の確認にも使用する |
| `feedback-danger-surface` | 失敗の通知の背景。不透明にする |
| `feedback-danger-solid` | 取り消せない操作のボタンの背景。暗い文字を使用する |
| `feedback-danger-solid-hover` | 取り消せない操作のボタンに、ポインタを重ねた状態の背景。文字が暗いので、明るくする |
| `feedback-danger-text` | 暗い背景の上の、失敗の文字 |
| `feedback-fatal-default` | アプリの再起動が必要な失敗 |
| `feedback-fatal-surface` | アプリの再起動が必要な失敗の背景。不透明にする |
| `feedback-fatal-text` | 暗い背景の上の、アプリの再起動が必要な失敗の文字 |

`focus-ring` は、フォーカスのリングの色である。固定値で、太さは2px である。変更しない。

## Typography

文字の大きさは、用途で選択する（hint、aux、body、lead、section、title、display、hero）。固定値の下限は、本文が13px、全体が11px である。太さは4段階である。書体は OS の日本語の書体で、数字は幅をそろえる。

## Layout

余白には、2px ごとの段階（spacing の1から12）だけを使用する。同じ番号の角丸と同じ値である。段階にない値が必要な場合は、作成しないで質問する。

## Elevation & Depth

サイドバーと棋譜ペインの本文の背景は `background-default` にして、境界を線で区切る。盤と駒台の周囲は `background-stage`、ドックは `background-dock`、タイトルバーと棋譜ペインの見出しは `background-sunken` にする。他の領域を、背景の色の違いで区別しない。影を使用するのは、盤、駒台、ポップオーバー、メニュー、モーダルだけである。

## Shapes

角丸は、用途で選択する（row、control、surface、modal、pill）。外側の領域の角丸を大きくして、内側の要素の角丸は1段階以上小さくする。

## Components

この一覧にあるのは、実装の例の Button（primary、secondary）だけである。コンポーネントは components/_index.md で選択する。

## Do's and Don'ts

- Do: 盤、駒台、駒は実物の画像で表示して、他の要素より目立たせる
- Do: 状態を語で表示する。色とアイコンは、語を補助する目的で使用する。通知の種類を、色だけで区別しない
- Do: 数字の幅をそろえて、表の列の位置をそろえる。読み筋と、プログラムが定義した文字列は、等幅の書体で表示する
- Don't: 選択した項目を、半透明の白い背景で表示する。`color.background.selected` と太字で表示する
- Don't: 銅色を、装飾に使用する。使用する箇所は、`patterns/selection.md` に記載したものだけにする
- Don't: グラデーション、ぼかし、発光を使用する。影を使用してよいのは、盤、駒台、ポップオーバー、メニュー、モーダルだけである
- Don't: 設定の項目を、角丸の枠線で囲む。見出しと行で表示する
- Don't: 和風の装飾、白い背景の業務用 SaaS の外観、ゲーム用の機器の外観を使用する。依頼者の決定は、`brief.md` の「使用しない表現」に記載している
- Don't: ペインを、背景色の違いで区別する
- Don't: 装飾のために、動きを繰り返す
- Don't: 明るい背景のための指定を、使用する画面がない時点で追加する。コンポーネントは、暗い背景だけに対応する
