# 承認された一覧を適用する

## 適用する順序

1. 全部の Issue を、もう一度取得する。`updatedAt` を、保存した `snapshot.json` の値と比較する。値が変わった Issue は適用しないで、未適用として報告する
2. リポジトリのファイルを先に変更する。仕様書に移す案の内容と、本文を作成し直す Issue から移す測定の値を、`docs/` に記載する。閉じる Issue の番号を記載している仕様書の行も、実際の状態に合わせて変更する。検証のコマンドに合格する
3. `gh` で適用する。本文を作成し直す Issue を先に、閉じる Issue を後に適用する
4. 適用した番号を、`.claude/plans/issue-triage/<日付>/applied.log` に、1行に1つ記載する

事実を移した文書が `main` にマージされるまで、その Issue を閉じない。閉じた Issue のコメントのリンクを、読む人が開けないためである。先に他の Issue を適用して、PR がマージされた後に、同じ一覧でもう一度実行する。もう一度承認を得る必要はない。もう一度実行するときは、`applied.log` にある番号を適用しない。

## コマンド

```bash
# 本文を作成し直す
gh issue edit <N> --body-file <bodies/N.md>
gh issue edit <N> --add-label <ラベル> --remove-label <ラベル>

# 閉じる
gh issue close <N> --reason "not planned" --comment "<理由と、移した文書または PR を1行で>"
gh issue close <N> --reason completed --comment "<理由と、移した文書または PR を1行で>"
```

`--reason` の値とコメントの内容は、`docs/issue-guidelines.md` の「閉じる基準」に従う。重複を表す `--reason` の値は `gh` のバージョンによっては指定できないので、残す Issue の番号をコメントに記載する。

`gh issue edit --body` は、Projects (classic) の廃止の警告が原因で、エラーを表示しないで失敗する場合がある。適用の後に `gh issue view <N> --json body` で本文を確認する。本文が変わっていない場合は、次のコマンドを使用する。

```bash
gh api -X PATCH repos/<owner>/<repo>/issues/<N> -F body=@<bodies/N.md>
```

## 中止する条件

- 1件が失敗した場合は、その時点で中止する。適用済みの Issue と、未適用の Issue を報告する
- API の制限を超えないように、書き込みの間に1秒の間隔を空ける
- 件数が、承認された一覧と一致しない場合は、中止する
