# リリースの手順

`.github/workflows/release.yml` を回すときに知っておくこと。
**workflow のコメントに書かない。** ここを読むのは「リリースを出す人」「壊れたリリースを直す人」で、
yml の `strategy:` や `with:` の中を開く人ではない。

## 出し方

タグを push する。

```
git tag v0.3.0 && git push origin v0.3.0
```

`create-release` がリリースを作り（`draft: false`。`/releases/latest/download/` を
解決させるため）、`build` が4ジョブ（macOS arm64 / macOS x64 / Windows x64 / Linux x64）
走って資産を上げる。

**タグを push してから資産が揃うまで、リリースは資産ゼロで公開されている。**
`draft: false` なので `create-release` が終わった時点で `/releases/latest` はもう
新しい方を指し、前のバージョンの資産は見えなくなる。README の「最新版のダウンロード」も
そこへ飛ぶ。run 全体の実測は **5〜15分**（`gh run list --workflow=release.yml`）。
利用者が来ない時間帯に撃つか、資産が揃うまで見ている。

資産が揃ったらリリースノートを書く。yml が置くのは
`## What's new` の1行だけで、**既存のリリースの本文を書き換える経路は yml に無い**。
`v0.1.3` 以降は全て人手で書いている。雛形は前回のものを引き、書いたら反映する。

yml が置く本文には、公式サイトの入れ方（`https://obs-shogi.com/download/`）と
使い方（`https://obs-shogi.com/guide/`）への2行も入っている。書き換えるときも**この2行は残す**。
リリースを見た人がサイトへ来る道はここしかない。前回の本文を雛形にするなら、そちらに2行があるかを見る。

```
gh release view v0.2.1 --json body -q .body > notes.md
# notes.md を書き換えてから
gh release edit v0.3.0 --notes-file notes.md
```

ダウンロードの表を書くなら、資産名は下の「資産名」から取る。

`workflow_dispatch` でも撃てる。**組むソースはタグの木**だが、
**ビルドの手順は撃った ref の yml** から来る（両者は別）。

## タグとリリースの4通り

`create-release` が最初にやるのは、**タグとリリースがそれぞれ在るか**を別々に見ること。
片方だけ在る状態が実際に起きる（リリースを消してもタグは残る／dispatch はタグの無い状態で撃てる）。

| タグ | リリース | どうなるか                                                                               |
| ---- | -------- | ---------------------------------------------------------------------------------------- |
| あり | あり     | 既存のリリースへ、タグの木から組んだ資産を足す。撃ち直しの通常経路                       |
| あり | なし     | タグの上にリリースを作る。`target_commitish` はタグがあるので無視される                  |
| なし | あり     | **止める。** タグの木が無いので、撃った ref の先端から組んだ資産が既存のリリースへ混ざる |
| なし | なし     | 撃った ref の先端にタグごとリリースを作る。`workflow_dispatch` で新しく切る経路          |

**`create-release` を触るときは、この表を先に更新してから yml を書くこと。**
3行目と4行目はどちらも「タグが無い」なので、条件を1つにまとめると必ず巻き込む。
分けて書く。

## タグの制約

| 制約                                      | 理由                                                                    |
| ----------------------------------------- | ----------------------------------------------------------------------- |
| `vX.Y.Z` か `vX.Y.Z-N`（N は10進数）      | Windows は msi も作る。msi の版に数値以外を載せられない                 |
| X と Y は 255 以下、Z と N は 65535 以下  | 同じく msi の版の上限                                                   |
| `-` を含むと自動で pre-release 扱いになる | `isPrerel` が `tag.includes('-')` を見る。`/releases/latest` に載らない |

`on.push.tags` のパターンは `-` の後ろに何でも通すので、外れたタグでもワークフローは走る。
`create-release` の最初の手順（`scripts/check-release-tag.mjs`）が、**リリースを作る前に**落とす。
タグは残るので、消してから正しいタグを打ち直す（`git push origin :refs/tags/<タグ>`）。
規則は `src/__tests__/releaseTag.ts` で、tauri-cli の msi の検査に合わせてある。tauri-cli を上げたら、そちらの検査が変わっていないかを見る。

## 動作確認（空打ち）

空打ちは2段ある。

**上げずに組む空打ち。** リリースもタグも作らず、署名もせずに4本を組む。
タグの確認、版の刻印、各 OS の束ねまでを通す。

- `release.yml`・`tauri.conf.json`・`Cargo.toml`・`rust-toolchain.toml`・`package.json`・`package-lock.json`・タグの規則を触る PR では、自動で走る（版は `0.0.1-1` に固定。本物の空打ちで msi まで通った版）
- 手で撃つなら `gh workflow run release.yml --ref <ブランチ> -f tag=<タグ> -f dry_run=true`。タグが規則に合わないと、最初の手順で落ちる

署名と上げる側（資産名、`latest.json` の鍵と url）は見えない。組んだ物は配る物と同じではない
（`--no-sign` は更新器と macOS の署名を飛ばす）。どちらも必須のチェックではないので、赤くても PR は止まらない。

**本物の pre-release を作る空打ち。** 上げる側を見るにはこちらしか無い。
`-` を含まないタグで撃つと `/releases/latest` が置き換わり、
**既存の利用者全員にそのビルドが自動更新として降る。**

安全に確認するには `v0.0.1-1` を使う。`-` を含むので pre-release になり
`/releases/latest` に載らず、`-` の後ろが数字なので Windows の msi も通る。

確認すること:

1. **4ジョブ全部が緑**
2. **資産名が下の「資産名」の形になっている**。`releaseAssetNamePattern` の綴りを
   誤ると**黙って無視され**、CLI の既定名（`ObsShogi_0.0.1-1_amd64.AppImage` 系）になる

   ```
   gh api repos/Rioh1118/obs-shogi/releases/tags/v0.0.1-1 --jq '.assets[].name'
   ```

   ジョブのログに `Unexpected input(s)` が出ていないことも見る。

3. **`latest.json` の鍵が11個そろい、url を全部引ける**

   ```
   URL=https://github.com/Rioh1118/obs-shogi/releases/download/v0.0.1-1/latest.json
   curl -sL "$URL" | jq -r '.platforms | keys | length'
   curl -sL "$URL" | jq -r '.platforms[].url' | while read -r u; do
     curl -s -o /dev/null -w "%{http_code} $u\n" -H "Accept: application/octet-stream" -L "$u"
   done
   ```

   1本目が `11`、2本目が**全行 `200`**（`curl -I -L … | head -1` は途中の 302 を出すので使わない）。

   **1本だけ叩いて済ませない。** 4ジョブが同じ `latest.json` を read-modify-write するので、
   競り負けたときの結果は「url が壊れる」ではなく**「鍵が丸ごと落ちる」**（下の「同時に走らせない」）。
   落ちた側のプラットフォームでは更新の確認が「更新なし」を返すだけで、
   **エラーはどこにも出ない**。先頭の1本だけ見ると、Windows の鍵が落ちていても受入が通る。

   未認証の `api.github.com` は IP あたり 60 req/h の制限下にあるので、
   ここで詰まると「手動ダウンロードは通るのに自動更新だけ静かに失敗する」形になる。

終わったらリリースとタグを消す。本物の pre-release を作る空打ちのリリースには書いた本文が無いので、
そのまま消してよい。

```
gh release delete v0.0.1-1 --cleanup-tag -y
```

## 資産名

パターンは `ObsShogi-v[version]-[platform]-[arch][setup][ext]`。

**`[arch]` は bundle ごとに綴りが違う。** 同じ x86-64 に3通りの名前が出る。

| bundle           | `[arch]`  | 例                                      |
| ---------------- | --------- | --------------------------------------- |
| AppImage / deb   | `amd64`   | `ObsShogi-v0.2.1-linux-amd64.AppImage`  |
| rpm              | `x86_64`  | `ObsShogi-v0.2.1-linux-x86_64.rpm`      |
| Windows          | `x64`     | `ObsShogi-v0.2.1-windows-x64-setup.exe` |
| macOS (Intel)    | `x64`     | `ObsShogi-v0.2.1-darwin-x64.dmg`        |
| macOS (Apple Si) | `aarch64` | `ObsShogi-v0.2.1-darwin-aarch64.dmg`    |

**ダウンロードの URL を手で組む文書はここを見て書くこと。**

`darwin` は自動更新用の `.app.tar.gz` も出る。`.sig` は上げない
（`uploadUpdaterSignatures: false`）。署名は `latest.json` の `signature` に中身ごと入っている。
`latest.json` の `platforms` は bundle ごとに分かれた11個の鍵を持ち
（`linux-x86_64-appimage` / `-deb` / `-rpm` など）、**`[arch]` の綴りとは別の語**を使う。
`latest.json` を読む側はそちらの鍵を見ること。

## 資産が欠けたリリースの直し方

`fail-fast: false` なので、1つのジョブが落ちても残りは上がる。**リリースは公開されたまま残る。**

直し方は**失敗した場所**で分かれる。

| 失敗した場所                       | 直し方                                                                          |
| ---------------------------------- | ------------------------------------------------------------------------------- |
| ビルドの手順（`release.yml` 自身） | 直したブランチから**同じタグで `workflow_dispatch`**。手順は撃った ref から来る |
| タグの木（ソース側のコンパイル等） | 撃ち直しても再現する。**タグを付け替える**か新しいバージョンを切る              |

```
gh workflow run release.yml --ref <直したブランチ> -f tag=v0.3.0
```

**`--ref` を省くと既定ブランチの `release.yml` が走る。** UI の "Run workflow" の
ブランチ選択も既定ブランチが初期値。直したブランチを指さないと、同じジョブが同じ理由で落ちる。

**撃ち直す前に、前の run が終わっているか見ること。** `concurrency` の group は
タグなので、走っている run があると dispatch は **pending のまま起動しない**。
`fail-fast: false` なので1つのジョブが赤くなっても run は続いている。止めるならキャンセルする。

**どちらでも、先に資産を消すこと。**
撃ち直しは既存のリリースを再利用し、`tauri-action` は**同じ名前の資産しか差し替えない**。
前の run の資産が残ったまま `latest.json` にマージされ、
別の木から作った資産が1つのリリースに同居する。

```
gh release view v0.3.0 --json assets -q '.assets[].name' \
  | xargs -I{} gh release delete-asset v0.3.0 {} -y
```

**リリースごと消さない。** リリースノートは人手で書いたものが本文に入っており、
git にもどこにも写しが無い。消すと復元できない。資産だけ消せば
「タグあり／リリースあり」＝上の表の1行目に留まり、撃ち直しの通常経路に乗る。

リリースごと作り直す必要が本当にあるなら、先に本文を退避する。

```
gh release view v0.3.0 --json body -q .body > notes.md
gh release delete v0.3.0 -y
```

リリースを消してもタグは残るので、消したあと同じタグで撃てば
`createRelease` の経路に戻り、残骸の無い状態から組み直せる。

**資産が揃ったら、退避した本文を戻すこと。**

```
gh release edit v0.3.0 --notes-file notes.md
```

戻すまでの間、リリースの本文は yml が置く placeholder のままで公開されている。

## 同時に走らせない

`concurrency` の group はタグ（`github.event.inputs.tag || github.ref_name`）。
group が直列化するのは **run** で、1つの run の中の4ジョブは並行に走ったまま。
上げずに組む空打ちは何も上げないので、本物とは別の group にしてある。PR では PR ごと、
手で撃つときは `dry-<タグ>` で、PR の側だけ新しい push が古い run を取り消す。

push と dispatch を同じタグに対して撃つと、group が無ければ2つの run（計8ジョブ）が
同じ `latest.json` を read-modify-write して後勝ちになる。group はそれを止める。
**1つの run の中の4ジョブが同じ `latest.json` を触ることへの保護は無い。**
`tauri-action` は既存の `latest.json` を読んで自分の欄だけ差し替える read-modify-write で、
排他は無い。**競り負けると鍵が丸ごと落ちる**ので、本物の pre-release を作る空打ちでは鍵の数を数えること（「出し方」の3）。

実害は観測していない。`tauri-action@v1` で公開した v0.3.0・v0.3.1・v0.3.2・v0.4.0 の4本は、
どれも `latest.json` の鍵が11個そろっていた（2026-12-13 に数えた）。
保護が無いことは変わらないので、4本で済んだことを「起きない」と読まないこと。

## 次のリリースの前に UTM で見る項目

PR ごとには VM（UTM の Windows、Docker の Linux）を開かない。OS とやり取りするコードに触れた PR で、
レビューが機械で見えない項目を見つけたら（`REVIEW.md`「OS とやり取りするコードに触れた差分」）、その PR でここに1行足す。
次のリリースの前に1回、`docs/MIGRATION.md` の人の確認と一緒に見て、見た行は消す。結果はその版の確認の表に書く。

行の形: `- [ ] <OS>: <前の状態> で <操作> → <期待すること>（#<PR の番号>、<path:line>）`

いま積んである項目は無い。

## 関連

- #285 エピック: リリースワークフローが本番を壊す（非数値 pre-release と msi）
