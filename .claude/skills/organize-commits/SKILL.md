---
name: organize-commits
description: 作業ブランチのコミットを、PR に含める履歴に組み直して push する。`/gl-kit-code:review-and-fix` の後、PR を作成する前、`fixup!` のコミットが残っている場合、履歴を読みやすい単位に分ける場合に使用する。
argument-hint: "[基準のブランチ。省略すると origin/main]"
allowed-tools: Read, Grep, Bash, Write, AskUserQuestion
---

コミットの規則は `docs/rules/commits.md` が定義する。最初に読む。

ファイルの内容を、記憶から作成し直さない。履歴の組み直しは git の操作だけで実行する。対話型のコマンド（`git add -p`、エディタが起動する `rebase -i`）は使用しない。

## 手順0: 実行できる状態かどうかを確認する

次の条件に1つでも該当する場合は、作業を中止する。

- 作業ツリーに、コミットしていない変更がある（`git status --porcelain -uall` の出力が空ではない）
- リベースまたはマージの途中である

`fixup!` のコミットがなく、履歴が `docs/rules/commits.md` に従っている場合は、組み直さないで手順4に進む。

完了: 該当する条件が1つもない。該当した場合は、中止した理由を報告した。

## 手順1: バックアップのブランチを作成する

```bash
git fetch origin
git branch backup/<ブランチの名前>-<日付>
git merge-base HEAD origin/main   # <base>
git rev-parse @{u}                # <remote-head>。上流のブランチがない場合は省略する
```

コミットを変更する前に、バックアップのブランチを作成する。以後の手順で失敗した場合は、`git reset --hard backup/<...>` で元に戻す。

`<base>` と `<remote-head>` には出力されたハッシュをそのまま記載する。シェル変数は次のコマンドの呼び出しには残らない。`<W>` は、セッションの一時ディレクトリの絶対パスである。

完了: バックアップのブランチがある。`<base>` と `<remote-head>` のハッシュを記録した。

## 手順2: 計画を作成する

`git log --reverse --stat <base>..HEAD` で履歴を読む。推測で分割しない。計画を `<W>/plan.md` に記載する。1つのコミットごとに、順序、`docs/rules/commits.md` の「コミットの順序」の項目、コミットメッセージ、含める変更（元のコミット、または `path:ハンクの番号`）を記載する。

他のコミットにまとめない変更は、別のコミットとして計画に記載する。対象は、本体の変更がなくても意味がある修正、文書だけの変更、別の目的のリグレッションの修正である。

完了: 元の全部のコミットと全部のハンクが、計画のどれかのコミットに含まれている。

## 手順3: 組み直す

次の3つの方法を、単純な方法から順に使用する。組み合わせてよい。

`fixup!` のコミットを対象のコミットにまとめるだけの場合は、次のコマンドを実行する。

```bash
git rebase --autosquash <base>
```

コミットの順序を変更する場合は、`<W>/todo.txt` に、`pick <ハッシュ>` の行を、作成する順序（旧いコミットが先）で記載して、次のコマンドに渡す。

```bash
git -c sequence.editor="cp <W>/todo.txt" rebase -i <base>
```

環境変数をコマンドの前に記載する形式（`GIT_SEQUENCE_EDITOR=: git rebase -i <base>`）は、フック（`.claude/hooks/verify-gate.sh`）が拒否する。`-c sequence.editor=` を使用する。

1つのコミットを分ける場合は、全体の差分をハンクで分けて、`<base>` からコミットを作成し直す。`scripts/pick-hunks.mjs` は、差分からハンクを取り出すだけで、内容を作成しない。移動したファイルとバイナリのファイルのように、ハンクがないファイルは、`path:0` で指定する。

```bash
git diff --binary <base> backup/<...> > <W>/all.patch
node .claude/skills/organize-commits/scripts/pick-hunks.mjs list <W>/all.patch
git reset --hard <base>
```

計画のコミットごとに、次のコマンドを繰り返す。

```bash
node .claude/skills/organize-commits/scripts/pick-hunks.mjs pick <W>/all.patch <path:1,3> ... > <W>/step.patch
git apply --index --recount <W>/step.patch
git commit -m "<コミットメッセージ>"
```

- `--cached` ではなく `--index` を使用する。フックが検証するのは作業ツリーである。`--cached` を使用すると、移動または削除した旧いファイルが作業ツリーに残る
- `git commit` は、1回のコマンドの呼び出しに1つだけ記載する。本文は `-F <ファイル>` で渡す
- 1つのハンクを分割しない。行の単位の分割は git の操作だけでは実行できない
- コンフリクトが発生した場合は、`git rebase --abort` で中止して、計画を変更する。手作業で解決しない

完了: 計画の全部のコミットを作成した。`fixup!` のコミットが残っていない。

## 手順4: 検証する

```bash
git diff --exit-code backup/<...> HEAD
```

差分がある場合は、`git reset --hard backup/<...>` で元に戻す。履歴の組み直しではファイルの内容を1行も変更しない。

全部のコミットで、検証のコマンドに合格することを確認する。コマンドは変更したファイルの種類に合わせる。Rust を変更した場合は、`npm run verify:rust` も実行する。

```bash
git rebase -x "npm run verify" <base>
```

途中で失敗した場合は、`git rebase --abort` を実行して、手順2に戻る。所要時間はコミットの数と、`npm run verify` の1回の所要時間の積である。

完了: 差分がない。全部のコミットで検証に合格した。

## 手順5: 人に1回確認する

push は共有のシステムの変更なので、人に質問する（`docs/rules/decisions.md` の「人に質問する条件」）。組み直しの判断は `/gl-kit:decide` で決定する。

`git log --reverse --format='%h %s' <base>..HEAD` の一覧、他のコミットにまとめなかった変更とその理由、手順4の結果を提示する。`AskUserQuestion` で、1問だけ質問する。選択肢は「push する（推奨）」と「push しない」の2つである。

完了: push するかどうかの回答を受け取った。

## 手順6: push する

対象は自分の作業ブランチだけである。`main` と、他の人のコミットがあるブランチには実行しない。

```bash
git log --format='%an' <base>..@{u} | sort -u
git push --force-with-lease=<ブランチの名前>:<remote-head> origin <ブランチの名前>
```

期待するハッシュ（`<remote-head>`）を明示する。省略すると、直前の `git fetch` が原因で、`--force-with-lease` の検査が機能しない。上流のブランチがない最初の push は、`git push -u origin <ブランチの名前>` を実行する。

完了: push が成功した。リモートのブランチの先端が手元の `HEAD` と一致している。

## 手順7: 記録を更新して報告する

- 作業フォルダの `review.md` が記載しているコミットのハッシュを、新しいハッシュに変更する。1つのコミットに対応しないハッシュは、「他のコミットにまとめた」と記載する
- バックアップのブランチは、PR がマージされるまで残す

報告する内容は組み直す前と後のコミットの数、他のコミットにまとめなかった変更、手順4の結果、push の結果である。

完了: `review.md` のハッシュを変更して、報告した。
