# game-over — 対局 GUI が終局をどう知らせるか

**将棋・チェスの対局 GUI が、終局を利用者にどう知らせるか**の事実。方針は書かない。
規律と証拠の等級は `research/README.md` に従う。本文は [`game-over.md`](game-over.md)。

- 取得日: **2026-12-11**
- 取り方: OSS はソースを `gh api` で版を固定して読んだ（クローンしていない）。閉じた実装は公式のマニュアル・ヘルプの文面だけ。
  **どれも動かしていない。** 問い合わせ・アカウント作成はしていない
- 既にある記録と重ねない。将棋所・ShogiGUI の終局の記録は `research/other-guis/game-play.md` の「3. 終局の記録」、
  ShogiHome の終局の特殊な手と棋譜への記録は `research/shogihome/09-game-start-and-record.md` の「3. 終局の記録」にある。
  ここでは、それらに無い「利用者への知らせ方」（形・見出し・勝敗の言い方・終局後の操作）を足した

## 版

| 対象                                                   | 版                                                                                                                | 取り方                                                               |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| ShogiHome（`sunfish-shogi/shogihome`）                 | `43102b4bc37ab7351ac9370a952bba832a02bc76`（取得日の `main`。コミット日 2026-12-10）                              | ソース                                                               |
| tsshogi（ShogiHome の依存。終局の語と KIF の書き出し） | タグ `v2.3.4`（`3c7da76cda2615df85f01fa54d66696475767f3e`）。ShogiHome の `package.json` は `"tsshogi": "^2.3.4"` | ソース                                                               |
| lichess（`lichess-org/lila`）                          | `444375493f955e8863cc39b6780a456183a8d3a0`（取得日の `master`。コミット日 2026-12-10）                            | ソース                                                               |
| lishogi（`WandererXII/lishogi`）                       | `06f60af276e0595f29361c04826b5a4b3792da4a`（取得日の `master`。コミット日 2026-12-10）                            | ソース。依頼の対象外だが、lichess の将棋版で将棋の語を持つので足した |
| KIF 形式の原典                                         | `http://kakinoki.o.oo7.jp/kif_format.html`（「更新 2024/08/02 柿木　義一」）                                      | 公式の文面                                                           |
| Kifu for Windows                                       | `http://kakinoki.o.oo7.jp/Kifuw7.htm`（V7.81 の頁）                                                               | 公式の文面                                                           |
| chess.com                                              | `https://support.chess.com/en/articles/8584089-how-does-game-review-work`（頁の日付 September 25, 2026）          | 公式のヘルプ                                                         |

## 引用元のライセンスと著作権者

| 対象                             | ライセンス / 権利                     | 出典                  | この調査での扱い                                                                                |
| -------------------------------- | ------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------- |
| ShogiHome                        | MIT。Copyright (c) 2022 Kubo Ryosuke  | 版の `LICENSE`        | 画面の文言と短い式を原文どおり引く                                                              |
| tsshogi                          | MIT。Copyright (c) 2023 Kubo, Ryosuke | `v2.3.4` の `LICENSE` | 同上                                                                                            |
| lichess                          | AGPL-3.0                              | GitHub license API    | **コードは逐語で載せない。** パスと事実の要約、画面の短い文言（翻訳の文字列）を識別のために引く |
| lishogi                          | AGPL-3.0                              | GitHub license API    | 同上                                                                                            |
| KIF 形式の原典・Kifu for Windows | 閉じた文書。著作権は柿木義一          | 頁の署名              | 終局の語の定義を識別に要る範囲で短く引く                                                        |
| chess.com                        | 閉じたサービス。著作権は Chess.com    | 頁                    | 1文を引く                                                                                       |

## 失効条件

- ShogiHome: `src/renderer/store/index.ts` の `onGameClosed`、`src/renderer/view/dialog/InfoMessage.vue`、
  i18n の `gameEnded` `allGamesCompleted` が変わったとき。tsshogi の `formatSpecialMove` の表（`src/text.ts`）か、
  KIF の書き出しの `まで…手で` の組み立て（`src/kakinoki.ts`）が変わったとき
- lichess / lishogi: `ui/lib/src/game/view/status.ts`（lishogi は `ui/game/src/view/status.ts`）、
  `ui/round/src/view/replay.ts` の `renderResult`、`ui/round/src/view/button.ts` の `followUp`、
  `translation/source/site.xml` のキーが変わったとき
- KIF 形式の原典の「更新」日付が 2024/08/02 から変わったとき
- 閉じた実装は版を固定できない。ヘルプの文面が変わったら読み直す

## 調べていない・決着しなかった相手

| 相手                                 | 状態                                                                                                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 将棋所・ShogiGUI                     | **この調査では読み直していない。** 既存の `other-guis/game-play.md` を引くだけ                                                                         |
| 81Dojo                               | **[判定不能]。** 検索語 `81Dojo マニュアル 対局 終了 投了 結果 表示` で公式のヘルプの頁に当たらなかった                                                |
| 将棋ウォーズ                         | **[判定不能]。** 検索語 `将棋ウォーズ ヘルプ 対局終了 結果画面 感想戦 棋神解析` で公式のヘルプの頁に当たらなかった（当たったのは攻略記事と App Store） |
| 将棋倶楽部24                         | **調べていない**                                                                                                                                       |
| Arena（チェス）                      | **調べていない**                                                                                                                                       |
| Kifu for Mac・柿木将棋（対局ソフト） | **調べていない**                                                                                                                                       |
