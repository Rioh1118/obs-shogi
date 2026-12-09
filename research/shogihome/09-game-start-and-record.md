# 09 対局の開始・記録・終局

版: **`sunfish-shogi/shogihome` の `1decfc57bd1643004cb1b28f96ffc9917f10d1c6`（コミット日 2026-12-05、`package.json` の版は `1.31.0-alpha.0`）。**
取得日: 2026-12-09。`README.md` 冒頭の `de27f0c1c352` と版が違う。再取得は `REF` を差し替える。
棋譜の木の振る舞いは依存の **tsshogi `v2.3.4`**（`package-lock.json` の `node_modules/tsshogi`）の `src/record.ts` `src/kakinoki.ts` で確かめた。

- 全てソースを読んで確かめた。**アプリは動かしていない。** 実行時の見え方は読解からの導出。
- パスの行番号はこの版のもの。tsshogi の行番号には `tsshogi:` を前に付ける。
- `検討` は ShogiHome の `ResearchState`（`research/README.md` の規律8）。
- [02-game.md](02-game.md) にある型・時計・連続対局の話は繰り返さない。食い違いは末尾の節。
- 「無い」と書いた所の検索: `gh api search/code`（`repo:sunfish-shogi/shogihome`）は既定ブランチの索引を引く。取得日の `main` はこの版と同じ SHA だった。ほかに、取った各ファイルを `grep` した。
- 対象は1局ずつ進める対局（`GameManager`、`src/renderer/game/game.ts`）。並列対局（`parallel.ts`）、通信対局（`csa.ts`）、モバイル版のダイアログ（`MobileGameDialog.vue`）は読んでいない。

## 1. 「現局面」から始めたとき、対局の手は棋譜のどこに入るか

### 流れ

1. `startGame` は設定を保存し、`AppState.GAME` にして `gameManager.startLinear` を呼ぶ（`src/renderer/store/index.ts:715-753`）。[確定]
2. `startLinear` は開始時点の手数 `record.current.ply` を控えて `buildGameCoordinator` に渡す（`src/renderer/game/game.ts:172-178`）。[確定]
3. 各局の初めに `coordinator.next(recordManager)` が局面を用意する（`src/renderer/game/coordinator.ts:59-96`）。「現局面」の分岐は次のとおり。

```ts
      if (settings.startPosition === "current") {
        if (recordManager.record.current.ply !== currentPly) {
          recordManager.changePly(currentPly);
          recordManager.removeNextMove();
        }
```

（`src/renderer/game/coordinator.ts:64-68`）

4. 対局の手は `recordManager.appendMove` で今の節点の後ろに足す（`src/renderer/game/game.ts:371-375`）。`appendMove` は tsshogi の `Record.append` を呼ぶだけ（`src/renderer/record/manager.ts:545-555`）。[確定]

### 既にあった後続の手（本譜・分岐）

- [確定] **1局目では消さない。** 1局目の `next` の時点では今の手数が控えた手数と同じなので、上の `if` に入らない。消すのは2局目以降だけ。
- [確定] **1局目の手は分岐として足される。** `Record.append` は、今の節点に次の手が無ければ本譜の続きとして足す。次の手があれば、同じ手の節点がある場合はそこへ移り、無い場合は兄弟の最後に新しい分岐を足して、それを選択中の分岐にする（`tsshogi:src/record.ts:717-806`。関数の説明文は「既に同じ指し手が存在する場合はそのノードへ移動します」）。
  - 対局の手が既存の手と一致すると、**既存の節点に入る。** その節点のコメントと後続の木は残り、読み筋のコメントは既存のコメントの後ろに足される（`CommentBehavior.APPEND`、`game.ts:381-391`）。消費時間は上書きされる（`manager.ts:550-552`）。[確定]
- [確定] **連続対局（2局目以降）では、開始の手数より後を全部消す。** `changePly(currentPly)` で選択中の経路を戻り、`removeNextMove` がその節点の後続を兄弟ごと全部消す（`tsshogi:src/record.ts:886-897`「後続の手を全て削除します。」）。開く前からあった本譜・分岐と、1局目の手が全て消える。人が入る対局は `repeat` が 1 に限られる（`src/common/settings/game.ts:182-184`）ので、これが起きるのはエンジン同士だけ。
- [確定] 開始前に未保存の棋譜を確かめる口は見つからない。`startGame`、`showGameDialog`（`index.ts:420-424`）、`GameDialog.vue`、`GameMenu.vue` に `unsaved` の参照は無い（`grep unsaved`）。

### 対局前の手（根から現局面まで）

- [確定] **残る。** 「現局面」の経路は棋譜を作り直さない。`record.usi` は根からの手を含んだまま `startSearch` に渡る（`game.ts:335-336`）。
- [確定] 「現局面」のときは、開始の節点に「この局面から開始」のコメントを書かない（`coordinator.ts:88-90` の条件が `!== "current"`）。
- [確定] 最大手数は根からの手数で比べる（`record.current.ply >= maxMoves`、`game.ts:298-308`）。対局前の手も数に入る。
- [推定] 千日手の同一局面の数え上げにも対局前の手が入る。根拠: tsshogi の `repetitionCounts` は棋譜1本に1つで、手を進めると足し（`tsshogi:src/record.ts:1026-1034`）、戻ると引く（`decrementRepetition`）。対局の開始で数え直す呼び出しは `game.ts` に無い。

### ヘッダの書き換え

各局の初めに `setGameStartMetadata` が呼ばれる（`game.ts:233-240`、本体は `manager.ts:478-504`）。[確定]

| 欄（tsshogi の鍵 / KIF の名前）                                      | 書く値                                             | 条件                                                         |
| -------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------ |
| `TITLE` / 表題                                                       | `連続対局 n/N`                                     | 連続対局（`maxGames >= 2`）のときだけ（`coordinator.ts:91`） |
| `BLACK_NAME` / 先手、`WHITE_NAME` / 後手                             | 席の名前。人は `t.human`＝「人」、エンジンは登録名 | 名前が空でないとき                                           |
| `DATE` / 対局日                                                      | `getDateString()`                                  | 常に                                                         |
| `START_DATETIME` / 開始日時                                          | `getDateTimeString()`                              | 常に                                                         |
| `TIME_LIMIT` / 持ち時間                                              | 先後が同じとき1つ                                  | 先後で文字列が同じとき                                       |
| `BLACK_TIME_LIMIT` / 先手持ち時間、`WHITE_TIME_LIMIT` / 後手持ち時間 | 先後別                                             | 先後で違うとき                                               |

- [確定] 持ち時間の書式は、加算がどちらかにあれば `秒+秒読み+加算`（CSA V3 の形）、無ければ `MM:SS+秒読み2桁`（`manager.ts:66-72`、`493-502`）。
- [確定] 「現局面」では既存のヘッダを消さない。上の欄を上書きするだけで、ほかの欄（棋戦など）は残る。消す呼び出しは `setGameStartMetadata` に無い。先後同じ持ち時間で始めても、前からある `BLACK_TIME_LIMIT` は消えない。
- KIF の名前は `tsshogi:src/kakinoki.ts:98-133` の `metadataNameMap`。

### 平手・駒落ち・SFEN との違い

| 開始局面     | 棋譜                                                                                                            | 対局前の手                          | 開いていたファイルとの結び付き          |
| ------------ | --------------------------------------------------------------------------------------------------------------- | ----------------------------------- | --------------------------------------- |
| 現局面       | そのまま。後ろに足す                                                                                            | 残る                                | 残る（`recordFilePath` を変えない）     |
| 平手・駒落ち | `resetByInitialPositionType` → `clearRecord` で作り直す（`coordinator.ts:86`、`manager.ts:165-173`、`192-194`） | 無い                                | 切れる（`_recordFilePath = undefined`） |
| SFEN         | `importRecord(USI, markAsSaved)` で差し替える（`coordinator.ts:77-84`、`manager.ts:175-186`）                   | `moves` を含む USI ならその手が入る | 切れる                                  |
| 局面集       | 同上（`coordinator.ts:69-76`）                                                                                  | 同上                                | 切れる                                  |

- [確定] 作り直すときは、tsshogi の `Record.clear` がヘッダを空にする（`this.metadata = new RecordMetadata()`、`tsshogi:src/record.ts:530-542`）。
- [確定] 作り直す前に、未保存なら今の棋譜をバックアップに書く（`saveBackupOnBackground`、`manager.ts:150-163`）。
- [確定] SFEN と局面集で開始が0手目でないとき、開始の節点のコメントを「この局面から開始」（`t.beginFromThisPosition`）で**置き換える**（`updateComment`、`coordinator.ts:88-90`、`manager.ts:407-411`）。

## 2. 保存

- [確定] **自動保存は終局のときに1回だけ書く。** `end()` が終局の手を足した後、`enableAutoSave` なら `onSaveRecord(autoSaveDirectory)` を呼ぶ（`game.ts:529-532`）。対局中に書く呼び出しは `game.ts` に無い。
- [確定] 名前は `generateRecordFileName`（`src/renderer/helpers/path.ts:40-88`）。雛形はアプリ設定の `recordFileNameTemplate`、既定 `{datetime}{_title}{_sente}{_gote}`（`src/common/file/path.ts:1`）。日時はヘッダの日付から取る。
- [確定] 形式はアプリ設定の `defaultRecordFileFormat`（既定 `KIF`、`src/common/settings/app.ts:423`）。拡張子もそこから付く（`index.ts:918-928`）。
- [確定] **開いていたファイルは上書きしない。** 書き先は `autoSaveDirectory` と生成した名前を繋いだ道（`index.ts:924`）。
- [確定] 書いた後、棋譜の結び付き先が自動保存したファイルに変わり、未保存の印が消える（`exportRecordAsBuffer` → `updateRecordFilePath`、`manager.ts:313-324`、`139-148`）。ファイルの履歴にも足される。
- [確定] 自動保存しないとき、「現局面」で始めた棋譜は開いていたファイルと結び付いたまま。終局後の「棋譜を上書き保存」（`MenuEvent.SAVE_RECORD` → `saveRecord({ overwrite: true })`、`src/renderer/ipc/setup.ts:95-97`）は、対局の手を含めてそのファイルに書く（`index.ts:1627-1683`）。
- [確定] 自動保存の既定: 保存先が決まっていれば有効（`enableAutoSave: !!opts?.autoSaveDirectory`、`src/common/settings/game.ts:100`）。デスクトップ版はポータブル版でなければ `書類/ShogiHome` を渡す（`src/background/settings.ts:76`、`272-282`）。Web 版は自動保存を有効にすると検証で弾く（`src/common/settings/game.ts:237-246`）。
- [確定] 終局後は `AppState.NORMAL` に戻る（`index.ts:873-889`）。手の追加・移動・削除・特殊な手の挿入は `NORMAL` のときだけ許される（`index.ts:1391-1395`、`1433-1455`、`1477-1480`）ので、終局後は普通に編集でき、保存（上書き・名前を付けて）もメニューから使える（`src/background/window/menu.ts:109-110` は `[AppState.NORMAL]`）。
- Web のモバイル版は棋譜が変わるたびに KIF を `localStorage` に書く（`src/renderer/store/webapp.ts:52-60`）。対局専用の処理ではない。

## 3. 終局の記録

- [確定] **終局は特殊な手として棋譜に足す。** `end()` が `appendMove({ move: specialMoveType, elapsedMs })` を呼ぶ（`game.ts:514-518`）。コメントには書かない。
- [確定] **勝敗はヘッダに書かない。** 終局で書くヘッダは終了日時だけ。

```ts
  setGameEndMetadata(): void {
    this._record.metadata.setStandardMetadata(RecordMetadataKey.END_DATETIME, getDateTimeString());
    this._unsaved = true;
  }
```

（`src/renderer/record/manager.ts:506-509`）

| 起きたこと                                       | 特殊な手                                                    | 出典                                        | KIF の語（`tsshogi:src/kakinoki.ts:682-697`） |
| ------------------------------------------------ | ----------------------------------------------------------- | ------------------------------------------- | --------------------------------------------- |
| 投了（人のボタン・エンジンの `bestmove resign`） | `RESIGN`                                                    | `game.ts:424-434`、`players/usi.ts:307-309` | 投了                                          |
| エンジンが解釈できない手を返した                 | `RESIGN`（エラーも出す）                                    | `players/usi.ts:315-319`                    | 投了                                          |
| 合法でない手（エンジン）                         | `FOUL_LOSE`（エラー「反則手: …」も出す）                    | `game.ts:362-367`                           | 反則負け                                      |
| 千日手                                           | `REPETITION_DRAW`                                           | `game.ts:405-408`                           | 千日手                                        |
| 連続王手の千日手                                 | 王手した側が手番なら `FOUL_LOSE`、そうでなければ `FOUL_WIN` | `game.ts:395-404`                           | 反則負け / 反則勝ち                           |
| 最大手数                                         | `IMPASS`                                                    | `game.ts:298-308`                           | 持将棋                                        |
| トライ                                           | `TRY`                                                       | `game.ts:411-419`                           | トライ                                        |
| 入玉宣言                                         | 判定で `ENTERING_OF_KING` / `DRAW` / `FOUL_LOSE`            | `game.ts:436-468`                           | 入玉勝ち / 持将棋 / 反則負け                  |
| 時間切れ                                         | `TIMEOUT`                                                   | `game.ts:470-483`                           | 切れ負け                                      |
| 中断                                             | `INTERRUPT`                                                 | `game.ts:485-498`                           | 中断                                          |

- [確定] 勝ち負けの向きは、終局時に手番の側を基準に決める（`specialMoveToPlayerGameResult`、`game.ts:674-694`）。
- [確定] `INTERRUPT` と宣言の `DRAW` は勝敗に写らない（同関数が `null` を返す）。このときエンジンに `gameover` を送らず、連続対局の集計では `invalid` に数える（`game.ts:574-603`、`615-628`）。
- [確定] 1局だけの対局が特殊な手で終わると、「対局終了（投了）」のような通知を出す（`${t.gameEnded}（${formatSpecialMove(...)})`、`index.ts:873-889`）。
- [確定] 終局の処理でエラーが出ると状態を `PENDING` にする（`game.ts:561-564`）。その後の `stop()` は `PENDING` からでも `INTERRUPT` で終える（`game.ts:485-498`）。

## 4. 開始局面の種類

- [確定] 型: `InitialPositionType | "current" | "sfen"`、連続対局では `"list"` が加わる（`src/common/settings/game.ts:22-24`）。
- [確定] 画面の選択肢の並び（`src/renderer/view/dialog/GameDialog.vue:149-186`）: 現在の局面 / SFEN / 局面集 / 平手 / 香落ち / 右香落ち / 角落ち / 飛車落ち / 飛車香落ち / 二枚落ち / 四枚落ち / 六枚落ち / 八枚落ち / 十枚落ち。
- [確定] 既定は平手（`InitialPositionType.STANDARD`、`src/common/settings/game.ts:92`）。
- [確定] SFEN は `position ` / `sfen ` で始まらない素の SFEN なら `sfen ` を補う（`coordinator.ts:42-55`、検証は `src/common/settings/game.ts:191-205`）。
- 局面集（`.sfen` のファイル）は名前だけ。順番かシャッフル、何手目から始めるかを持つ（`src/renderer/game/start_position.ts`）。

## 5. 持ち時間

- [確定] 形は `{ timeSeconds, byoyomi, increment }`、既定 `{ 0, 30, 0 }`（`src/common/settings/game.ts:8-20`）。
- [確定] 先後別: 「後手に異なる時間を設定」を入れたときだけ `whiteTimeLimit` を持つ。入れないと消す（`GameDialog.vue:582-590`）。先後入れ替えのボタンは、先後別が有効なら時間も入れ替える（`GameDialog.vue:609-617`）。
- [確定] 検証（`src/common/settings/game.ts:154-173`）: 持ち時間と秒読みが両方 0 は不可（「持ち時間と秒読みが両方とも0です。」）。秒読みと加算の併用は不可（「秒読みとフィッシャールールは併用できません。」）。後手の時間にも同じ検査をする。
- [確定] **秒の単位では入れられない。** 持ち時間の欄は時間と分の2つで、`(hours * 60 + minutes) * 60` に直す（`GameDialog.vue:47-50`、`568`）。
- [確定] 欄の `min` / `max`: 時間 0–99、分 0–59、秒読み 0–60、増加 0–99（`GameDialog.vue:47-66`）。`validateGameSettings` に上限の検査は無い。
- [確定] 欄の並び（`GameDialog.vue:43-136`）: 左の列に先手の「持ち時間 [時間][分]」「秒読み [秒]」「増加 [秒]」「エンジンの時間切れあり」。右の列に後手の同じ3欄（先後別が無効なら入力不可）と「後手に異なる時間を設定」。下に「先後入れ替え」。SPRT のときは後手の欄を隠す。

## 6. 規則

### 持将棋・トライ

- [確定] `jishogiRule` は なし / 24点法 / 27点法 / トライルール、既定 27点法（`src/common/settings/game.ts:26-31`、`106`、画面 `GameDialog.vue:228-236`）。
- [確定] トライルールは、玉が相手の玉の初期位置（先手は 5一、後手は 5九）へ動いた時点で `TRY` で終える（`game.ts:411-419`）。

### 入玉宣言

- [確定] **人の席にも宣言の口がある。** 操作盤の「勝ち宣言」ボタンは、人の手番で、規則が24点法か27点法のときだけ出る（`src/renderer/view/main/ControlPane.vue:42-54`）。メニューの「宣言勝ち」は人の手番なら規則を問わず押せる（`src/background/window/menu.ts:251`、`src/renderer/ipc/setup.ts:262-272`）。どちらも「宣言しますか？」の確認を挟む（`ControlPane.vue:251-258`）。
- [確定] エンジンの `bestmove win` は、人の宣言と同じ `onWin` に入る（`players/usi.ts:311-314`）。
- [確定] **宣言は検算する。** 規則がなしかトライなら `FOUL_LOSE`。24点法・27点法なら tsshogi の `judgeJishogiDeclaration` で判定し、勝ち・引き分け・負けに振り分ける（`game.ts:436-468`）。
- [確定] 対局中は「持将棋の点数」ボタンが出る（`ControlPane.vue:66-74`）。

### 最大手数

- [確定] 既定 1000（`src/common/settings/game.ts:105`）。根からの手数が届いたら `IMPASS` で終える。直前の2手のどちらかが王手なら延ばす（`game.ts:298-308`）。

### 千日手・連続王手

- [確定] 手を足すたびに確かめる。同一局面が4回目（`tsshogi:src/record.ts:1049-1051`）で、どちらかの王手が続いていれば連続王手、そうでなければ引き分け（`game.ts:394-409`、`tsshogi:src/record.ts:1065-1085`）。

### エンジンへ規則を伝えるか

- [確定] **伝えない。** 対局の設定から `setoption` を組む処理は無い。`setoption` は登録したオプションの値を起動時に送るだけ（`src/background/usi/engine.ts:788-794`、[08-engine-behaviour.md](08-engine-behaviour.md) §3）。
  - 検索語: `EnteringKingRule`、`MaxMovesToDraw` は `src/common/i18n/usi.ts`（日本語名の表、51・69行）だけに当たる。`jishogiRule` `maxMoves` の当たりは設定・対局・画面・試験・i18n で、`src/background/usi/` と `src/renderer/players/` には無い。`USI_Variant` は0件。

### `gameover` の送り方

- [確定] 終局すると、先手・後手の順に `gameover win|lose|draw` を送る（`game.ts:615-628`、`src/background/usi/index.ts:481-495`）。
- [確定] そのエンジンが思考中（`go` の後）か先読み中なら、先に `stop` を送り、次に来る `bestmove` を捨てる数を1つ増やしてから `gameover` を送る（`src/background/usi/engine.ts:559-589`）。
- [確定] 中断では `gameover` を送らず、`quit` だけを送る（`game.ts:545-552` → `close` → `usiQuit`）。`quit` は思考中でも `stop` を先に送らない（`engine.ts:389-415`）。

## 7. エンジンの時間切れ（`enableEngineTimeout`）

- [確定] 既定は無効（`src/common/settings/game.ts:96`）。画面の文言は「エンジンの時間切れあり」。
- [確定] **無効のとき、エンジンの時計が尽きても負けにしない。** `stop` を送って対局を続ける。

<!-- prettier-ignore -->
```ts
    // エンジンの時間切れが無効の場合は通知を送って対局を継続する。
    const player = this.getPlayer(color);
    if (player?.isEngine() && !this.coordinator.enableEngineTimeout) {
      player.stop().catch((e) => {
        this.onError(new Error(`GameManager#timeout: ${t.failedToSendStopCommand}: ${e}`));
      });
      return;
    }
```

（`src/renderer/game/game.ts:473-480`）

- [確定] **猶予は無い。** 残りが0になった時点で `stop` を送る。人の席はこの設定に関わらず時間切れで負ける。
- [確定] 時計は時間切れの時点で止まる（`clearTimer`、`src/renderer/game/clock.ts:121-124`）。`stop` の後に返った手には、止まった時点の消費時間が付く（`game.ts:369-375`）。[推定] 実際にかかった時間はこれより長い。時計を止めた後に `elapsedMs` を更新する処理が `clock.ts` に無いことから。
- 別物: アプリ設定の `engineTimeoutSeconds`（既定 10、1–300、`src/common/settings/app.ts:443`、`601`）は、起動時に `usi` から `usiok` までを待つ上限（`engine.ts:591-596`、`796`）。対局の時計とは関係しない。[確定]

## 8. 席の組み合わせ

- [確定] **人対人ができる。** 先手・後手の両方の選択に人が出る（`containsHuman` は SPRT でなければ true、`GameDialog.vue:14-40`）。検証は人がいるとき連続対局と並列を1に限るだけ（`src/common/settings/game.ts:180-187`）。両方の席に同じ `humanPlayer` が入る（`src/renderer/players/builder.ts:19-20`）。
- [確定] **エンジン同士のとき、人ができるのは中断だけ。** 投了と勝ち宣言のボタンは人の手番（`isMovableByUser`）のときだけ出る（`ControlPane.vue:42-65`）。メニューからでも人の手番でなければ何もしない（`setup.ts:251-272`）。`humanPlayer.resign()` は待っている手番が無ければ何もしない（`src/renderer/players/human.ts:51-55`）。
- [確定] 中断の確認は連続対局のときだけ出す（「連続対局を中断しますか？」）。1局なら確認せず中断する（`index.ts:824-851`）。
- [確定] **「待った」は無い。** 対局中は手の移動・削除が `NORMAL` 限定で止まる（`index.ts:1433-1455`、`1477-1480`）。盤の操作は人の手として `humanPlayer.doMove` に渡るだけ（`src/renderer/view/main/BoardPane.vue:116-122`）。
  - 検索語: `takeback` `takeBack` は0件。`待った` の当たりは `specs/wasm-engine-abi.md:235`（「待った末に」）と `docs/webapp*` 下の生成物・`src/coi-bootstrap.js` で、機能ではない。`undoMove` は `wasm/` と定跡・変換の処理だけ。`ja.ts` の `undo: "元に戻す"` は対局の口ではない（`game.ts` `ControlPane.vue` `GameMenu.vue` `menu.ts` に参照が無い）。

## 9. 対局中の検討

- [確定] **対局中に検討を始められる。** 操作盤の「検討」ボタンは `researchState` だけを見る（`ControlPane.vue:8-26`）。メニューの「検討開始/終了」は状態の制限が無い（`appStates: null`、`menu.ts:262`）。`showResearchDialog` と `startResearch` も `ResearchState` だけを見る（`index.ts:985-1029`）。
- [確定] **対局を始めても検討を止めない。** `startGame` に `stopResearch` の呼び出しは無い（`index.ts:715-753`。`stopResearch` の呼び出し元は画面とメニューだけ）。
- [確定] 検討は棋譜の局面が変わるたびに追従する。対局の手を足すと `changePosition` から `updateResearchPosition` に届き（`index.ts:205-210`、`1360-1362`）、100ms の遅延の後に新しい局面で読み直す（`src/renderer/store/research.ts:119-143`）。
- [確定] 検討の読みは棋譜のコメントではなく、節点の `customData.researchInfo` に入る（`index.ts:1047-1049` → `manager.ts:520-524`）。

## 10. 盤の向き（`humanIsFront`）

- [確定] 既定 true。画面の文言は「人を手前に表示する」（`GameDialog.vue:254-259`）。
- [確定] 各局の初めに1回だけ合わせる（`goNextGame` → `adjustBoardOrientation`、`game.ts:251`、`284-292`）。先手が人で後手がエンジンなら反転を解き、その逆なら反転する。
- [確定] **人対人とエンジン同士では何もしない。** 今の向きのまま始まる（同じ関数の条件が片側だけ人のとき）。
- [確定] 反転はアプリ設定の `boardFlipping` を書き換える（`index.ts:911-916`）。

## 11. 読み筋のコメント

- [確定] `enableComment`（既定 true、文言「コメントを出力する」）が有効で、手に読みの情報が付いているとき、**その手の節点**のコメントの後ろに足す（`game.ts:380-391`）。足すのは手を棋譜に入れた直後なので、コメントの持ち主は今指した手。
- [確定] 付ける情報は、`bestmove` の直前の `multipv 1` の読み。読み筋の先頭が指した手と同じならそれを外す（`players/usi.ts:321-332`、`395-423`）。評価値は先手から見た値に直す（`sign`、同 403-415 行）。
- [確定] 人の手と、定跡から選んだ手には読みが付かないので、コメントは付かない（`human.ts:45-49`、`players/usi.ts:231-235`）。
- [確定] 書式 `searchCommentFormat` は対局ダイアログに欄が無い。開始のときにアプリ設定の値（文言「コメントの形式」、既定 `SHOGIHOME`）を写す（`GameDialog.vue:577`、`src/common/settings/app.ts:456`）。
- [確定] 書式ごとの形（`src/common/record/comment.ts`）:

| 書式        | 形                                                                                                                                | 出典                                                           |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `SHOGIHOME` | 行ごとに `*詰み=先手勝ち:N手`、形勢の語（「互角」「先手有利」など）、`*評価値=`、`*読み筋=`、`*深さ=`、`*ノード数=`、`*エンジン=` | 148-183 行。形勢の語の閾値は `src/common/record/score.ts:1-21` |
| `FLOODGATE` | `* <評価値> <CSA の手>…`。詰みは ±30000                                                                                           | 185-199 行                                                     |
| `CSA3`      | Floodgate の形に ` #<ノード数>` を足す                                                                                            | 201-204 行                                                     |
| `SHOGIGUI`  | `*対局 深さ N ノード数 N 評価値 N 読み筋 ▲…`                                                                                      | 206-230 行                                                     |

- 対局の手のコメントの印は `*`、検討の印は `#`（`comment.ts:156`）。[確定]

## 12. 対局ダイアログの項目と既定値

出典は `src/renderer/view/dialog/GameDialog.vue`（項目と並び）、`src/common/settings/game.ts:87-111`（既定）、`src/common/i18n/locales/ja.ts`（文言）。[確定]
既定は保存済みの設定が無いときの値。ダイアログは開くたびに前回の設定を読む（`GameDialog.vue:436-465`）。

| 項目（画面の文言）                                                                                          | 既定                                                        | 出る条件                                               |
| ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------ |
| 題「対局」、右上に「SPRT」の切り替え                                                                        | SPRT 無効                                                   | 常に                                                   |
| 「先手（下手）」/「後手（上手）」の席（人・内蔵エンジン・登録エンジン）                                     | 両方「人」                                                  | 常に（SPRT では「検査対象エンジン」/「基準エンジン」） |
| 持ち時間 [時間][分]                                                                                         | 0時間0分                                                    | 常に                                                   |
| 秒読み [秒]                                                                                                 | 30                                                          | 常に                                                   |
| 増加 [秒]                                                                                                   | 0                                                           | 常に                                                   |
| エンジンの時間切れあり                                                                                      | 無効                                                        | 常に                                                   |
| 後手の持ち時間・秒読み・増加                                                                                | 先手と同じ値を表示                                          | SPRT でないとき。下の切り替えが無効なら入力不可        |
| 後手に異なる時間を設定                                                                                      | 無効                                                        | SPRT でないとき                                        |
| 先後入れ替え（ボタン）                                                                                      | —                                                           | SPRT でないとき                                        |
| 開始局面                                                                                                    | 平手                                                        | 常に                                                   |
| 局面集のファイル［選択］、シャッフル、[ ]手目                                                               | 空、無効、無効（1）                                         | 開始局面が局面集のとき                                 |
| SFEN の入力欄                                                                                               | 空                                                          | 開始局面が SFEN のとき                                 |
| 最大手数                                                                                                    | 1000                                                        | 常に                                                   |
| 連続対局                                                                                                    | 1                                                           | SPRT でないとき                                        |
| 並列数                                                                                                      | 1                                                           | 常に                                                   |
| 持将棋                                                                                                      | 27点法                                                      | 常に                                                   |
| 1局ごとに手番を入れ替える                                                                                   | 無効                                                        | SPRT でないとき                                        |
| コメントを出力する                                                                                          | 有効                                                        | 常に                                                   |
| エンジン異常終了時の復旧                                                                                    | 無効                                                        | 常に                                                   |
| 人を手前に表示する                                                                                          | 有効                                                        | SPRT でないとき                                        |
| 棋譜を自動で保存する ＋ 保存先［選択］                                                                      | 保存先があれば有効（デスクトップの既定は `書類/ShogiHome`） | 常に                                                   |
| Elo0・Elo1・α・β・MaxGames と既定の組                                                                       | 0.5 / 2.5 / 0.05 / 0.05 / 100000                            | SPRT のとき                                            |
| 警告（早期 Ponder、スレッド数の合計が CPU コア数の 90%・100% 超、`USI_Hash` の合計がメモリの 80%・100% 超） | —                                                           | 条件に当たるとき（`GameDialog.vue:349-366`）           |
| 「対局開始」（Enter）/「キャンセル」（Escape）                                                              | —                                                           | 常に                                                   |

## 02-game.md と食い違った点

`de27f0c1c352` と比べ、`src/common/settings/game.ts`、`src/renderer/game/{game,coordinator,clock}.ts`、`src/renderer/players/{player,human,builder}.ts`、`src/common/game/{time,result}.ts`、`src/common/settings/player.ts`、`src/renderer/record/manager.ts`、`ControlPane.vue`、`GameDialog.vue` を `diff` した。

| 02 の記述                             | この版                                                                                    | 根拠                                                                |
| ------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| §2 の `SingleGameSettings` の欄の一覧 | `restartEngineOnCrash: boolean`（既定 false）が増えた。画面の「エンジン異常終了時の復旧」 | `src/common/settings/game.ts:43-44`、`97`、`GameDialog.vue:248-253` |

ほかの差分は、エラーに `cause` を付けた変更（`game.ts:220`、`643-645`）と、対局ダイアログの早期 Ponder の警告の追加で、02 の記述と食い違わない。

補足（食い違いではない）: 02 §4 の `searchCommentFormat` は設定の型にある欄だが、対局ダイアログは開始のたびにアプリ設定の値で上書きする（§11）。
