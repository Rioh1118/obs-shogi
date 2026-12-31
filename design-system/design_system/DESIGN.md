---
version: alpha
name: ObsShogi
description: ObsShogi のデザインシステム。値は design_system/tokens/ から生成している。
colors:
  background-default: "#151819"
  background-hover: "#212525"
  background-selected: "#262b2c"
  surface-raised: "#212525"
  surface-field: "#1b1f20"
  surface-veil: "#000000"
  text-default: "#e8e4da"
  text-subtle: "#a9acad"
  text-disabled: "#727778"
  text-inverse: "#171b1c"
  accent-default: "#dc9c69"
  commit-solid: "#e8e4da"
  commit-solid-hover: "#ffffff"
  border-weak: "#363a3b"
  border-strong: "#797e7f"
  chart-sente: "#e8e4da"
  chart-gote: "#8fa5b4"
  feedback-danger-default: "#ff9c98"
  primary: "{colors.commit-solid}"
  focus-ring: "#c8a07c"
typography:
  body:
    fontFamily: Lato, Hiragino Sans, Yu Gothic UI, Noto Sans JP, sans-serif
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.5385
  section:
    fontFamily: Lato, Hiragino Sans, Yu Gothic UI, Noto Sans JP, sans-serif
    fontSize: 16px
    fontWeight: 600
    lineHeight: 1.5
  title:
    fontFamily: Lato, Hiragino Sans, Yu Gothic UI, Noto Sans JP, sans-serif
    fontSize: 20px
    fontWeight: 600
    lineHeight: 1.4
  display:
    fontFamily: Lato, Hiragino Sans, Yu Gothic UI, Noto Sans JP, sans-serif
    fontSize: 28px
    fontWeight: 600
    lineHeight: 1.4286
rounded:
  row: 0px
  control: 3px
  surface: 3px
  pill: 999px
spacing:
  "1": 4px
  "2": 8px
  "3": 12px
  "4": 16px
  "5": 24px
  "6": 32px
  "7": 48px
components:
  button-primary:
    backgroundColor: "{colors.commit-solid}"
    textColor: "{colors.text-inverse}"
    rounded: "{rounded.control}"
    padding: 4px 12px
    typography: "{typography.body}"
  button-secondary:
    backgroundColor: "{colors.background-default}"
    textColor: "{colors.text-default}"
    rounded: "{rounded.control}"
    padding: 4px 12px
    typography: "{typography.body}"
---

<!-- 生成したファイルである。手作業で編集しない。design_system/tokens/ の JSON と principles.md を変更して、npm run ds:build で生成し直す。 -->

# ObsShogi Design System

## Overview

緑系の黒い背景、砂色の文字、銅色のアクセントで構成する。盤、駒台、駒は実物の画像で、トークンの対象に含めない。

### 1. 盤を、画面の中で最も明るい面にする

盤だけを、明るい木の面にする。他の要素は、黒に近い1色の背景（`color.background.default`）、石の色の文字（`color.text.default`）、細い線で構成する。駒台は、同じ木の画像に暗い色を重ねて、盤より目立たないようにする。色を変更する場合は、盤の画像と一緒に表示して、色を決定する。

例: 盤と駒台に、影と側面を付けない。明るい背景の領域を、盤のほかに作成しない。

### 2. 正確に、次の操作が分かるように、短く伝える

画面の文と表示は、対局の記録係と同じ性格にする。優先する順序は、発生した事柄を正確に伝えること、次に実行できる操作を示すこと、短くすることである。

例: 失敗を表示しなければ画面は簡潔になるが、発生した事柄が分からなくなるので、失敗を表示する。利用者が実行できる操作がある場合は、同じ場所にボタンを表示する。

### 3. 成功を表示しないで、失敗だけを表示する

処理が成功したことは表示しない。まれに発生する失敗のために、常に表示する行を追加しない。失敗した場合だけ、既存の場所の語とボタンを変更する。

例: 棋譜の読み込みが成功した場合は、何も表示しない。失敗して、利用者が実行できる操作がある場合は、通知のバーと状態の語で表示する。

### 4. 値を比較する領域は、行の間隔を小さくして、位置を一致させる

1行に1項目を表示する。列の位置と、桁の位置を一致させる。行の間に線を表示しない。最も重要な1行は、背景ではなく、文字の大きさ（`font.size.section`）と太さで示す。

例: 候補手の表は、最善手の行だけを大きくする。ほかの行の読み筋は `color.text.subtle` にする。候補手の順序が変わる場合に、行が移動するアニメーションを使用しない。

### 5. 動きは、利用者の操作への応答だけに使用する

動きを使用するのは、押す、開く、選択する操作への応答である。繰り返す動きは、処理の完了を待つ間の表示だけに使用する。

例: 検討中であることは、点滅ではなく、語と、増加する経過時間で表示する。

### 6. コンポーネントは、入力の種類で決定する

同じ種類の入力には、全部の画面で同じコンポーネントを使用する。同じ行に並べるコンポーネントは、高さと枠線をそろえる。選択した項目と、盤に表示している局面に対応する行は、別の外観にする（`patterns/selection.md`）。

例: 2個から4個の選択肢には `segment`、5個以上の選択肢には `Select` を使用する。画面ごとに、選択の外観を作成しない。

### 7. 全部のペインを同じ背景色にして、線は少なくする

タイトルバー、サイドバー、盤の周囲、棋譜ペイン、ドックの背景は、`color.background.default` の1色にする。線（`color.border.weak`）は、ペインとペインの境界だけに表示する。見出しと内容の間、タブの下、行の間には表示しない。

例: 新しいペインを追加する場合は、背景色を追加しないで、境界の線1本で区切る。

### 8. 現在の余白と大きさは、意図した値として扱う

「大きい」「小さい」という評価だけで、変更しない。変更してよいのは、同じ役割のコンポーネントの値が異なる場合と、内容が収まらない場合、または操作できない場合である。依頼者が画面を指定して違和感を伝えた場合は、この原則を適用しないで、その画面を確認する。

例: スクロールバーを表示しないことは意図した外観なので、不具合として扱わない。

- スクロールバーを表示するのは、続きがあることを、下端を薄くする表示で示していないモーダルと領域だけである。製品のテスト（`src/__tests__/scssScrollbars.test.ts`）の `MAY_SHOW_SCROLLBAR` が、ファイルを列挙している

### 9. 盤の大きさを先に決定する

盤の大きさを決定した後に、残りの領域に棋譜ペインとドックを配置する。ボタン、通知、パネルのために、盤を小さくしない。

例: 手の移動の操作は、盤の下ではなく、棋譜ペインの下に配置する。通知のバーは、画面の下端に重ねて表示して、盤の位置と大きさを変えない。

### 10. 枠線で囲むのは、入力欄、ボタン、メニュー、モーダルだけにする

内容をまとめる領域についての規則である。`Key` のような小さい要素と、ポップオーバーには適用しない。内容をまとめる場合は、見出し、行、線を使用する。枠線で囲んだ領域の中に、枠線で囲んだ領域を配置しない。

例: 設定の1つの項目は、見出しと行で表示する。角丸の枠線、または背景のグラデーションで囲まない。

### 11. 長い内容、空の状態、失敗、小さいウィンドウで確認してから、画面に追加する

フィクスチャで、この4つの状態を撮影して、表示の不具合がないことを確認する（`npm run ds:screens`）。長い名前は、折り返すか、末尾を省略する。長い文は、折り返す。件数が増える一覧は、一覧の中でスクロールして、周囲の要素を移動しない。

例: プリセットが14件ある場合も、詰み探索の設定の位置を変更しない。通知のバーは、最も新しい1件を表示して、残りは件数で表示する。

### 12. 補足は、小さくしないで、色で区別する

文字の大きさは、本文（13px）、見出し（16px）、最初に実行する設定を案内する画面の題（20px）、対局の時計（28px）の4つだけにする。補足は、本文と同じ大きさで、`color.text.subtle` にする。長時間読む利用者がいるためである。

例: 件数、注記、状態の語も13px で表示する。

### 13. 確定のボタンの塗りは、1つの画面に1つまでにする

塗り（`color.commit.solid`）は、その画面またはパネルで最後に実行する操作だけに使用する。ほかの操作は、枠線、または文字だけにする。取り消せない操作は、塗りを使用しないで、`color.feedback.danger.default` の枠線と文字にする。

例: フォルダ選択では「フォルダを選択」だけを塗る。設定の一覧の「使う」は枠線にする。

## Colors

色は、用途を示す名前（semantic のトークン）だけを使用する。`primary` は、確定のボタンの背景の色（`commit-solid`）である。テーマは1つである。

| 名前 | 用途 |
| --- | --- |
| `background-default` | 全部のペインの背景。盤の周囲、ドック、タイトルバーも同じ色にする。盤を、画面の中で最も明るい面にするためである |
| `background-hover` | ポインタを重ねた行とボタンの背景 |
| `background-selected` | 選択した項目と、現在の局面の行の背景。現在の局面の行には、左端に color.accent.default の線も表示する |
| `surface-raised` | 重ねた面（メニュー、通知）の背景。color.border.strong の枠線と一緒に使用する |
| `surface-field` | 入力欄の背景。color.border.strong の枠線と一緒に使用する |
| `surface-veil` | モーダルの背後の幕 |
| `text-default` | 本文、見出し、値の文字 |
| `text-subtle` | 説明、補足、表の見出し、選択していないタブの文字。補足は、小さくしないで、この色で区別する |
| `text-disabled` | 押せない操作の文字。コントラスト比が4.5:1より小さいので、無効の要素だけに使用する |
| `text-inverse` | 明るい背景（確定のボタン）の上の文字 |
| `accent-default` | 現在の局面の行と、使用中のプリセットの左端の線、盤の直前の指し手の升、検索の語と一致した文字の下線。ほかの箇所には使用しない |
| `commit-solid` | 確定のボタンの背景。暗い文字を使用する |
| `commit-solid-hover` | 確定のボタンに、ポインタを重ねた状態の背景。文字が暗いので、明るくする |
| `border-weak` | ペインの境界と、行の区切りの線 |
| `border-strong` | 入力欄、ボタン、メニュー、モーダルの枠線。背景とのコントラスト比を3:1以上にする |
| `chart-sente` | 先手の指し手の評価値の線と点 |
| `chart-gote` | 後手の指し手の評価値の線と点 |
| `feedback-danger-default` | 失敗と警告の文字、アイコン、線、取り消せない操作のボタンの枠と文字。通知の種類は、語、アイコン、操作で区別する |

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

- Do: 盤を、画面の中で最も明るい面にする
- Do: 状態を語で表示する。色とアイコンは、語を補助する目的で使用する。通知の種類を、色だけで区別しない
- Do: 数字の幅を一致させて、表の列の位置を一致させる
- Do: 見出しは、本文と同じ書体（`font.family.sans`）にして、大きさ（`font.size.section`）と太さ（`font.weight.strong`）で示す
- Do: アイコンだけで意味が分からない操作には、文字を付ける
- Don't: 選択した項目を、半透明の白い背景で表示する。`color.background.selected` の背景で表示する
- Don't: 銅色を、選択しただけの項目、タブ、ボタン、見出しに使用する。使用する箇所は、`patterns/selection.md` に記載したものだけにする
- Don't: グラデーション、ぼかし、発光を使用する。影を使用してよいのは、メニュー、ポップオーバー、通知、モーダルだけである。盤と駒台に影を付けない
- Don't: 設定の項目を、角丸の枠線で囲む。見出しと行で表示する
- Don't: 和風の装飾、白い背景の業務用 SaaS の外観、ゲーム用の機器の外観を使用する。依頼者の決定は、`brief.md` の「使用しない表現」に記載している
- Don't: ペインを、背景色の違いで区別する
- Don't: 指し手を強調するために、書体を変更する
- Don't: 装飾のために、動きを繰り返す
- Don't: 明るい背景のための指定を、使用する画面がない時点で追加する。コンポーネントは、暗い背景だけに対応する
