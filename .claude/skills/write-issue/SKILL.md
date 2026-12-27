---
name: write-issue
description: 実装またはレビューの途中で見つけた作業を、Issue として1件作成する。仕様書から複数の Issue を作成する場合は、依頼者に `/spec-to-issues` の実行を提案する。
argument-hint: "[見つけた作業を1行で]"
allowed-tools: Read, Grep, Glob, Bash
---

Issue の規則は `docs/issue-guidelines.md` が定義する。最初に読む。規則をこのファイルに複製しない。

対象は6週間以内に着手すると決定した作業だけである（`CLAUDE.md` の「作業の手順」）。決定していない事柄とアイデアは、`docs/issue-guidelines.md` が指定する文書に記載する。

## 手順

1. 再現を確認する。実際に操作するか、テストで再現する
2. 同じ内容の Issue を検索する（`gh issue list --state all --search "<語>"`）
3. 作業の詳細を、Issue を作成する前に、リポジトリの文書に記載する。測定した値とコードの場所は、仕様書の、現在の実装が満たしていない条件の節（節の名前は `docs/spec/README.md` が定義する）、またはレビューの報告に記載する。詳細を記載する文書がない作業は、先に文書を作成する
4. 本文を作成する。形式は `.github/ISSUE_TEMPLATE/task.yml` に従う。不具合は `bug_report.yml`、親 Issue は `tracking.yml` に従う
5. ラベルを選択する。`gh label list --limit 100` で、ラベルが存在することを確認する。存在しないラベルを指定すると、`gh` はエラーで終了する
6. Issue を作成する

```bash
# 不具合の場合は、--label bug と、--label important または --label nit を追加する（選択の基準は docs/issue-guidelines.md の「ラベル」）
gh issue create --title "..." --body-file <一時ディレクトリ>/issue.md --label <領域のラベル>
```

完了: 本文が文字数の上限以内である。本文に、詳細を記載した文書へのリンクと、作業を見つけた出典がある。詳細を記載した文書に、Issue の番号を記載している。
