# 終局の知らせ方（2026-12-11）

版・ライセンス・失効条件・調べていない相手は [`README.md`](README.md)。方針は書かない。

論点は全対象で同じ6つ。

- G1 終局を知らせる形（モーダル／盤の上の表示／棋譜の欄だけ／音）
- G2 見出しの文言
- G3 勝敗の言い方（先手・後手か、対局者名か、利用者から見た勝ち・負けか、引き分けの語）
- G4 終局の理由の語
- G5 手数の言い方
- G6 終局後に出す操作

等級は `research/README.md` の語彙。ソースで `[確定]` と書いたものは**その版のソースを読んで確かめた**という意味で、
**動かして確かめたものではない。** 閉じた実装は、公式の文面そのものを `[確定]`、そこからの読み取りを `[推定]`（根拠を併記）にした。

---

## 1. ShogiHome

版 `43102b4b`。パスはこの版のもの。tsshogi のパスには `tsshogi:` を前に付ける（版 `v2.3.4`）。
対象は1局ずつ進める対局（`AppState.GAME`）。並列対局と通信対局は終局の知らせ方だけ見た。

### G1 形

- [確定] **モーダルのダイアログ。** 終局すると `onGameClosed` がメッセージのキューに1件積む（`src/renderer/store/index.ts:873-890`）。
  キューに1件以上あると `App.vue` が `InfoMessage` を出す（`src/renderer/view/App.vue:14`）。
  `InfoMessage` は `<dialog>` を `showModalDialog` で開く（`src/renderer/view/dialog/InfoMessage.vue:57-58`）。
  ダイアログは情報のアイコンと本文、閉じるボタンを持つ（同 `1-36`）
- [確定] 1局だけの対局と、2局以上の連続対局で中身が変わる。

<!-- prettier-ignore -->
```ts
    if (results && results.total >= 2) {
      useMessageStore().enqueue({
        text: t.allGamesCompleted,
        attachments: getMessageAttachmentsByGameResults(results),
        withCopyButton: true,
      });
    } else if (specialMoveType) {
      useMessageStore().enqueue({
        text: `${t.gameEnded}（${formatSpecialMove(specialMoveType, this.record.current.nextColor)})`,
      });
    }
```

（`src/renderer/store/index.ts:878-888`）

- [確定] 通信対局（CSA）の終局ではメッセージを積まない。`onCSAGameClosed` は状態を `NORMAL` に戻すだけ（`index.ts:904-909`）
- [確定] 並列対局の終局は連続対局と同じ「連続対局終了」と集計（`index.ts:892-902`）
- [確定] 終局の理由は棋譜に特殊な手として足す（`src/renderer/game/game.ts:514-518`。詳細は `shogihome/09-game-start-and-record.md` の3）
- 終局の音: `src/renderer/game/game.ts` の音の呼び出しは時計のビープ（`beepShort` `beepUnlimited` `stopBeep`）だけ。
  `end()`（`game.ts:500-564`）の中に音を鳴らす呼び出しは無い。[確定]（`game.ts` と `src/renderer/devices/audio.ts` を `beep` `play` `sound` `audio` で検索）

### G2 見出し

- [確定] 1局: `対局終了` / `Game Ended`（`src/common/i18n/locales/ja.ts:175`、`en.ts:175`）。本文は `対局終了（投了)` の形の1行（閉じ括弧は半角。`index.ts:873-890`）で、見出しと本文の区別は無い
- [確定] 連続対局・並列対局: `連続対局終了` / `All Games Completed`（`ja.ts:163`、`en.ts:163`）
- [確定] 対局中に経過を見る口は `対局の経過` / `Game Progress`（`ja.ts:162`、`index.ts:853-862`）

### G3 勝敗の言い方

- [確定] **1局のときは勝者を書かない。** 本文は `対局終了（<理由の語>）` だけ。勝ち負けの向きが入るのは反則のときだけで、
  `先手の反則負け` `後手の反則負け` の形（`tsshogi:src/text.ts:189-202`。色は `record.current.nextColor` を渡す）
- [確定] 連続対局の集計は**対局者名**で並べる。名前の下に `勝ち数` `勝ち数(先手)` `勝ち数(後手)`、続けて `引き分け` `有効対局数` `無効対局数`、
  `レーティング差 (引き分け無効)`、二項検定か SPRT の値（`index.ts:108-162`、`ja.ts:164-171`）
- 利用者から見た「勝ち／負け」の語: 終局の知らせの中には無い [確定]（上の2つの組み立てが全部）

### G4 理由の語

[確定] 本文の括弧の中は tsshogi の `formatSpecialMove` の表（`tsshogi:src/text.ts:164-183`）。対局で出うるもの（`shogihome/09` の3の表）:

| 特殊な手                 | 知らせの語（`formatSpecialMove`）         | KIF に書く語（`tsshogi:src/kakinoki.ts:679-697`） |
| ------------------------ | ----------------------------------------- | ------------------------------------------------- |
| `RESIGN`                 | 投了                                      | 投了                                              |
| `INTERRUPT`              | 中断                                      | 中断                                              |
| `REPETITION_DRAW`        | 千日手                                    | 千日手                                            |
| `IMPASS`                 | 持将棋                                    | 持将棋                                            |
| `DRAW`（宣言で引き分け） | 引き分け                                  | 持将棋                                            |
| `TIMEOUT`                | 切れ負け                                  | 切れ負け                                          |
| `ENTERING_OF_KING`       | **入玉**                                  | **入玉勝ち**                                      |
| `TRY`                    | トライ                                    | トライ                                            |
| `FOUL_LOSE` / `FOUL_WIN` | 先手の反則負け / 後手の反則負け（色つき） | 反則負け / 反則勝ち                               |

- [確定] 中断でも `onClosed` を呼ぶので（`game.ts:539-552`）、1局のときは `対局終了（中断）` が出る。
  1局の対局を止めるときは確認を挟まない。連続対局は `連続対局を中断しますか？` を挟む（`index.ts:824-836`、`ja.ts:808`）

### G5 手数

- [確定] 終局の知らせに手数は無い（上の組み立てが全部）
- [確定] **KI2** に書き出すとき、終局の手は `まで<N>手で…` の1行になる（`tsshogi:src/kakinoki.ts:923-948`。`exportKI2` の中、883 行から）。`N` は特殊な手の ply − 1。
- [確定] **KIF** に書き出すとき（`exportKIF`、`kakinoki.ts:827-872`）は、特殊な手を `  78 投了  (…)` の形の手の行として書き、`まで` の行を作らない（別の目の確認で訂正。2026-12-11）

<!-- prettier-ignore -->
```ts
        ret += `まで${node.ply - 1}手で`;
        if (isKnownSpecialMove(node.move)) {
          const [next, last] = node.nextColor === Color.BLACK ? ["先手", "後手"] : ["後手", "先手"];
          switch (node.move.type) {
            case SpecialMoveType.RESIGN:
              ret += `${last}の勝ち`;
              break;
            case SpecialMoveType.TIMEOUT:
              ret += `時間切れにより${last}の勝ち`;
              break;
            case SpecialMoveType.ENTERING_OF_KING:
              ret += `${next}の入玉勝ち`;
              break;
            case SpecialMoveType.FOUL_WIN:
              ret += `${next}の反則勝ち`;
              break;
            case SpecialMoveType.FOUL_LOSE:
              ret += `${next}の反則負け`;
              break;
            default:
              ret += specialMoveToString[node.move.type];
              break;
```

（`tsshogi:src/kakinoki.ts:923-944`）。つまり KI2 では、投了は `まで77手で先手の勝ち`、千日手は `まで<N>手で千日手`、中断は `まで<N>手で中断` の形 [確定]

- [確定] 読むときは `まで、?([0-9]+手で)?` で始まる行を終局の行として読む（`tsshogi:src/kakinoki.ts:243`）。
  `時間切れ` で始まれば `TIMEOUT`、末尾が `反則勝ち` `反則負け` `入玉勝ち` ならそれぞれ、ほかの `…勝ち` は `RESIGN` として読む（同 `523-544`）

### G6 終局後の操作

- [確定] 1局: ボタンは `閉じる` / `Close` の1つだけ（`InfoMessage.vue:33-35`、`ja.ts:20`）。Esc でも閉じる（`data-hotkey="Escape"`）
- [確定] 連続対局・並列対局: `コピー` / `Copy`（集計を Markdown にしてクリップボードへ。`InfoMessage.vue:29-31,80-82`、`ja.ts:32`）と `閉じる`
- [確定] 再戦・保存・解析への口はダイアログに無い。閉じた後は `AppState.NORMAL` に戻り（`index.ts:889`）、保存などはメニューから
  （`shogihome/09` の2）

---

## 2. KIF 形式の原典（柿木義一「棋譜ファイル KIF 形式」）

頁 `http://kakinoki.o.oo7.jp/kif_format.html`、「更新 2024/08/02 柿木　義一」。

### G4 理由の語

- [確定] 「指し手には、通常のもの以外に、終局・中断時の次の表記がある」として次を挙げる（9．指し手の表記方法）:
  - 「中断」（説明なし）
  - 「投了」 手番側が投了したことを示す。投了するまでの消費時間を記録する。
  - 「持将棋」 持将棋になったことを示す。
  - 「千日手」 直前の手で千日手になったことを示す。「千日手」の消費時間は 0 となる。
  - 「切れ負け」 時間切れで負けを示す。
  - 「反則勝ち」 直前の指し手が反則であることを示す。
  - 「反則負け」 その指し手の手番側が何らかの反則で負けたことを示す。反則の内容は、コメントで記録できる。
  - 「入玉勝ち」 手番側が入玉宣言で勝ったことを示す。入玉宣言で持将棋になった場合は「持将棋」とする。入玉宣言で、条件を満たさず、負けとなった場合は「反則負け」とする。
  - 「不戦勝」「不戦敗」 先手（上手）の不戦勝／不戦敗
  - 「詰み」「不詰」 主に、詰将棋で使用する。
- [確定] 例の棋譜は `3 中断         ( 0:03/ 0:00:19)` で終わり、その後に `まで…` の行は無い（3．棋譜ファイルの例）

### G5 手数（`まで◯手で◯手の勝ち`）

- **[判定不能]** 原典の頁に `まで…手で…の勝ち` の行の定義は無い（頁の本文を `まで` `勝ち` `終局` で検索。`まで` は1件で、「投了するまでの消費時間」（137 行目）の中。終局の行ではない。`勝ち` は上の「反則勝ち」「入玉勝ち」だけ）。
  ほかの公式の頁（`Kifuw7.htm` `Kifuw.htm` `kshogi.htm` `kifujqa.htm`）も `まで` は0件。
  Web 検索 `"まで" "手で先手の勝ち" 柿木 KIF 形式 仕様` でも原典に当たらなかった。
  この行を書く実装の例は ShogiHome（tsshogi）の上の G5

### G1・G2・G3・G6

- 原典は棋譜の形式だけを定める。知らせ方の記述は無い（対象外）

---

## 3. lichess（`lichess-org/lila`）

版 `44437549`。対局の画面（`ui/round`）。英語は `translation/source/site.xml`、日本語は `translation/dest/site/ja-JP.xml`。

### G1 形

- [確定] **モーダルを出さない。** 終局を受ける `endWithData`（`ui/round/src/ctrl.ts:573-612`）は、勝敗と状態を書き込み、盤を止め、音を鳴らし、タブの題を変える。
  ダイアログを開く呼び出しは無い（`ctrl.ts` と `ui/round/src/view/main.ts` を `dialog` `modal` で検索して0件。`endGameView` は禅モードを外すだけ、`main.ts:75-81`）
- [確定] **棋譜の欄の末尾**に結果を出す。`renderResult` が指し手の並びの後ろに `1-0` / `0-1` / `½-½` と状態の文を置く（`ui/round/src/view/replay.ts:66-94`、`124`）
- [確定] **音**: 対局者（観戦者でない）で2手より多いとき、勝ちなら `victory`、負けなら `defeat`、勝者なしなら `draw` を鳴らす。詰みのときは詰みの音と重ならないよう遅らせる（`ctrl.ts:598-604`）
- [確定] **タブの題**: 終局（中止を含む）で `Game Over - …` にする（`ui/round/src/title.ts:37-50`）。日本語は `終局`

### G2 見出し

- [確定] 見出しの役の文言はタブの題の `Game Over` / `終局`（`site.xml:8`、`ja-JP.xml:8`）だけ。棋譜の欄の結果には見出しが無い
- [確定] 中止は `Game aborted` / `対局を中止しました`（`site.xml:308`、`ja-JP.xml:293`）のキーもある

### G3 勝敗の言い方

- [確定] **色**で言う。`<理由> • White is victorious`（`whiteIsVictorious` / `白の勝ちです`）。区切りは `•`（`ui/lib/src/game/view/status.ts:73`）
- [確定] 記号で `1-0` `0-1` `½-½`（`replay.ts:69-78`）
- [確定] 引き分けは `Draw` / `引き分け`。理由を前に付け `Threefold repetition • Draw` の形（`status.ts:92-100`）
- 利用者から見た「勝ち／負け」の語は状態の文に無い [確定]（`status.ts:72-122` が全部）。音だけが利用者から見た勝ち負けで分かれる（G1）

### G4 理由の語

[確定] `ui/lib/src/game/view/status.ts:72-122` の組み立て。英 / 日は `site.xml` / `ja-JP.xml` の文字列。

| 状態               | 英                                             | 日                                        |
| ------------------ | ---------------------------------------------- | ----------------------------------------- |
| `mate`             | Checkmate                                      | チェックメイト                            |
| `resign`           | White resigned / Black resigned                | 白が投了しました / 黒が投了しました       |
| `stalemate`        | Stalemate                                      | ステイルメイト                            |
| `outoftime`        | White ran out of time（続けて勝者か `• Draw`） | 白が時間切れになりました                  |
| `timeout`（退席）  | White left the game                            | 白が退席しました                          |
| `draw`（50手）     | Fifty moves without progress • Draw            | 50 手中駒取りもポーンの手もなし           |
| `draw`（3回同形）  | Threefold repetition • Draw                    | 同形三復                                  |
| `draw`（戦力不足） | Insufficient material • Draw                   | 戦力不足                                  |
| `draw`（合意）     | Draw by agreement                              | 合意によるドロー                          |
| `aborted`          | White aborted the game / White didn't move     | 白がゲームを中止しました / 白、手を指さず |
| `cheat`            | Cheat Detected                                 | 不正行為検出                              |

- [確定] サーバ側の文（PGN などに使う `modules/tree/src/main/StatusText.scala:10-31`）は別の文面で、`White wins by checkmate.` `Black resigns.` `Draw by stalemate.` `White wins on time.` `Game was aborted.` の形

### G5 手数

- [確定] 状態の文に手数は入らない。`ply` は手番の色を決めるのにだけ使う（`status.ts:80,91,104`）

### G6 終局後の操作

- [確定] 対局者には `followUp` の並び（`ui/round/src/view/button.ts:262-292`）: `Rematch` / `再対局`（再戦を受けられるとき）、
  `New opponent` / `新しい相手`（ロビー・プール・ローカルの対局）、大会なら `View tournament`、`Analysis board` / `棋譜解析`
- [確定] 観戦者には `watcherFollowUp`（`button.ts:294-310`）: 再戦の観戦、大会、解析
- [確定] 大会の対局は `Back to tournament` と解析（`button.ts:207-244`）

---

## 4. lishogi（`WandererXII/lishogi`）

版 `06f60af2`。lichess から派生した将棋の対局サイト。依頼の対象外だが、将棋の語を持つので足した。

### G1 形

- [確定] 終局のモーダルは無い。lichess と同じく棋譜の欄の末尾に状態の文を置く（`ui/round/src/view/replay.ts:43-80`、`107`）。
  対局者として見ていると、勝った側には `victorious`、負けた側には `defeated` のクラスを付ける（`replay.ts:55-58`）
- [確定] 記号の `1-0` は出さない（`replay.ts` を `1-0` `0-1` で検索して0件）
- [確定] 音 `victory` / `defeat` / `draw`（`ui/round/src/ctrl.ts:722-731`）
- [確定] タブの題 `gameOver`（`ui/round/src/title.ts:43`）。英 `Game Over`、日 `終局`
- [確定] 唯一のモーダルは段級が上がったときの `昇級しました！` / `You ranked up!`（`ctrl.ts:712-720` → `rankChangeModal` `747-777`）。終局の知らせではない

### G3 勝敗の言い方

- [確定] `<理由> - <色>の勝ちです`（`xIsVictorious`: `%s is victorious` / `%sの勝ちです`、`replay.ts:73-75`）
- [確定] 色の名は利用者の設定と駒落ちで変わる。平手は `先手` `後手`（または `Sente` `Gote`、`Black` `White`）、駒落ちは下手・上手の側（`ui/shogi/src/color-name.ts:7-22`）

### G4 理由の語

[確定] `ui/game/src/view/status.ts:18-82`。英 / 日は `translation/source/site.xml` / `translation/dest/site/ja-JP.xml`。

| 状態              | 英                           | 日                 |
| ----------------- | ---------------------------- | ------------------ |
| `mate`            | Checkmate                    | 詰み               |
| `resign`          | %s resigned                  | %sが投了しました   |
| `repetition`      | Repetition                   | 千日手             |
| `perpetualCheck`  | Perpetual check              | 連続王手の千日手   |
| `impasse27`       | Impasse                      | 持将棋             |
| `tryRule`         | Try rule（直書き。翻訳なし） | Try rule           |
| `outoftime`       | Time out                     | 時間切れ           |
| `timeout`（退席） | %s left the game             | %sが退席しました   |
| `illegalMove`     | Illegal move                 | 違法手             |
| `paused`          | Game was adjourned           | 封じ手されました   |
| `aborted`         | Game aborted                 | 対局を中止しました |
| `draw`            | Draw                         | 引き分け           |

### G5・G6

- [確定] 状態の文に手数は無い（`status.ts` の引数に手数が無い）
- [確定] 終局後の並びは `followUp`（`ui/round/src/view/button.ts:588-`）: `再対局` / `Rematch`、`新しい相手` / `New opponent`、大会、`棋譜解析` / `Analysis board`

---

## 5. 将棋所・ShogiGUI（既存の記録から）

この調査では読み直していない。`research/other-guis/game-play.md`（取得 2026-12-09）の該当だけを引く。

- 将棋所
  - G1: 終局をダイアログで知らせるかは**公式の文面に無い**（同ファイル、検索語 `終局` `対局終了` `対局後`）。
    全対局を「対局結果一覧」（表示メニュー）に残す [確定]
  - G3: 対局結果一覧の結果は `先手(Bonanza 6.0)の勝ち` の形、引き分けは `引き分け`（写真 `images/GameList.png`）[確定]（写真）。**先手・後手に対局者名を添える**
  - G4: 終局の理由を最後の指し手として表示する（`入玉勝ち`）。連続王手の千日手は最終手のコメントに `連続王手の千日手により先手（後手）の勝ち` [確定]。
    一覧では「『詰み』と『投了』以外の原因で終局した場合、その理由をコメント欄に表示します」[確定]
  - G5: 一覧に `手数` の列 [確定]（写真）
  - G6: 一覧のボタン `全て消去` `消去` `開く` `閉じる` [確定]（写真）
- ShogiGUI
  - G1: 1局の終局の知らせ方は**公式の文面に無い**（同ファイル、検索語 `終局` `対局終了` `対局後`）。
    「結果ダイアログで音を再生する — 棋譜解析完了時や連続対局完了時に音声を再生します」[確定] から、連続対局の完了時に結果のダイアログと音がある
  - G4: `入玉勝ち`（「入玉宣言を入玉勝ちに変更」）[確定]。ほかの語は公式の文面に無い

---

## 6. Kifu for Windows

- [判定不能] V7 の頁（`Kifuw7.htm`）は版ごとの変更点の一覧で、終局の知らせ方の記述は無い。
  検索語 `まで` `終局` `投了` `勝ち` `対局終了` `中断`。当たったのは「投了のしおりへ行けなかった問題を修正」「局面印刷：投了等入力時の最終駒印刷を改善」だけ。
  対局ソフトではなく棋譜の管理と再生のソフト（「将棋棋譜管理プログラム『Kifu for Windows』V7.81」）

---

## 7. chess.com

- [確定] 終局で**ポップアップ**を出し、そこに緑の `Game Review` ボタンがある:
  「After finishing a game on Chess.com, you’ll see a green 'Game Review' button on the game over pop-up message as well as on the right side of the screen.」
  （`support.chess.com/en/articles/8584089-how-does-game-review-work`、2026-09-25 の頁）
- G2〜G5 の文言、`Game Review` 以外のボタン: **公式のヘルプで確かめていない**（検索語 `support.chess.com game over screen rematch "game review" after game ends`。
  当たった再戦の話は利用者の掲示板で、公式の文面ではないので採っていない）

---

## 8. 論点 × 対象（短く）

|           | ShogiHome                                                                 | KIF 原典                                                                                              | lichess                                                                                          | lishogi                                                                       | 将棋所                                                    | chess.com           |
| --------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------- |
| G1 形     | モーダル（1局・連続とも）。音なし [確定]                                  | 対象外                                                                                                | 棋譜の欄の末尾＋音＋タブの題。モーダルなし [確定]                                                | lichess と同じ [確定]                                                         | 対局結果一覧に残す。終局時の表示は文面に無い              | ポップアップ [確定] |
| G2 見出し | 対局終了 / 連続対局終了 [確定]                                            | 対象外                                                                                                | Game Over / 終局（タブの題）[確定]                                                               | 終局（タブの題）[確定]                                                        | 文面に無い                                                | 未確認              |
| G3 勝敗   | 1局は勝者を書かない。連続は対局者名ごとの勝ち数 [確定]                    | 「先手（上手）の不戦勝」など手番・先後で書く [確定]                                                   | 白の勝ちです・1-0・引き分け [確定]                                                               | 先手の勝ちです（駒落ちは下手・上手）[確定]                                    | 先手(名前)の勝ち・引き分け [確定]（写真）                 | 未確認              |
| G4 理由   | 投了・中断・千日手・持将棋・切れ負け・入玉・トライ・先手の反則負け [確定] | 中断・投了・持将棋・千日手・切れ負け・反則勝ち・反則負け・入玉勝ち・不戦勝・不戦敗・詰み・不詰 [確定] | チェックメイト・白が投了しました・ステイルメイト・白が時間切れになりました・同形三復 ほか [確定] | 詰み・投了しました・千日手・連続王手の千日手・持将棋・時間切れ・違法手 [確定] | 入玉勝ち・連続王手の千日手により先手（後手）の勝ち [確定] | 未確認              |
| G5 手数   | 知らせには無し。KI2 に「まで77手で先手の勝ち」（KIF には書かない）[確定]  | 「まで…」の行の定義は無い [判定不能]                                                                  | 無し [確定]                                                                                      | 無し [確定]                                                                   | 一覧の「手数」列 [確定]（写真）                           | 未確認              |
| G6 操作   | 閉じる（連続はコピー＋閉じる）[確定]                                      | 対象外                                                                                                | 再対局・新しい相手・棋譜解析 [確定]                                                              | 再対局・新しい相手・棋譜解析 [確定]                                           | 一覧に 開く・閉じる 等 [確定]（写真）                     | Game Review [確定]  |
