# チェスの GUI は「記録に書かずに局面を試す盤」をどう作っているか

調べた日: 2026-12-19。事実だけを書く。方針と良し悪しは書かない。

## 等級と調べ方

- `[確定]` 一次情報（公式ヘルプ、公開ソース）を自分で開いて確かめた
- `[推定]` 状況証拠だけ。何から推したかを併記する
- `[未確認]` 調べていない、または開けなかった
- `[判定不能]` 探したが見つからない。試した検索語と探した場所を併記する

ソースを読んだ対象と版:

| 対象 | リポジトリ | コミット（取得時の先頭） |
| --- | --- | --- |
| Lichess | github.com/lichess-org/lila | `e3d5db6a1e911daca10dcb10c9cd7deeaf802ee1`（2026-12-18） |
| Lichess が使う盤の規則ライブラリ | github.com/niklasf/chessops | `6e569db89d19c1a6d4cbd151d2c9c6e88f5174f4` |
| En Croissant | github.com/franciscoBSalgueiro/en-croissant | `e1cdb3cba0cab1112bc7fe3fe1e8141ea2f56665`（2026-12-18） |
| SCID vs PC | svn.code.sf.net/p/scidvspc/code | SVN リビジョン 3812（取得時の最新） |
| Scid（本家） | git.code.sf.net/p/scid/code | `4a0d935680980ef135db089d7292bac18f76b1ca`（2026-11-25） |

ウェブの資料の読み方:

- ChessBase 18 のヘルプは HTML を取得し、タグを除いた本文を自分で読んだ
- chess.com のヘルプと SCID vs PC のマニュアル（scidvspc.sourceforge.net/doc/）は、ページを取得して引用を返す道具で読んだ。SCID vs PC のマニュアルは直接の取得が 403 で拒否されたため。SCID vs PC の主張は、上のソースでも裏を取った
- アカウントは作っていない。ログインが要る画面は見ていない

---

## 1. Lichess（analysis board、study）

### Q1. 記録を見ているときに盤で駒を動かすと何が起きるか

- 指した手は、その局面の子として手順の木に足される。同じ手が既にあればその手へ移るだけで、上書きはしない。確認の窓は出ない `[確定]`
  - `ui/analyse/src/ctrl.ts` 570–619 行（`userMove` → `sendMove` → `addNodeLocally` → `addNode`）
  - `ui/lib/src/tree/tree.ts` 113–126 行（`addNode`: 既にある経路なら返すだけ、無ければ `children.push`）
- 対局の棋譜をサーバーで開いた解析画面では、足した手はブラウザの IndexedDB（`analyse-state`）に保存される。サーバー側の対局の記録は変わらない。study では IndexedDB に保存しない `[確定]`
  - `ui/analyse/src/idbTree.ts` 16–18 行（`moveDb`）、90–93 行（`onAddNode` で `movesDirty`）、107–108 行（`saveMoves` は `this.ctrl.study` のとき何もしない）
- 解析メニューに「Clear local data」が出るのは、手を足した・局所の解析がある・局所の評価値があるとき `[確定]`
  - `ui/analyse/src/view/actionMenu.ts` 164–175 行、`translation/source/site.xml` 553 行
- study では、手は `REC` が入っていて投稿権限があるときだけサーバーへ送られ、記録される `[確定]`
  - `ui/analyse/src/ctrl.ts` 594 行（`if (this.study) this.socket.sendAnaMove(move)`）
  - `ui/analyse/src/socket.ts` 112–118 行（`socketSendNodeData()` が偽なら送らない）
  - `ui/analyse/src/study/studyCtrl.ts` 284 行（`isWriting = vm.mode.write && !isGamebookPlay()`）、667–672 行（`socketSendNodeData` は `isWriting()` でなければ `false`）

### Q2. 記録に書かない一時の盤・試すモードがあるか

- 「試すモード」と名の付く入口は無い `[判定不能]`
  - 探した場所: `ui/analyse/src/`、`translation/source/site.xml`、`translation/source/study.xml`
  - 検索語: `trial`、`sandbox`、`scratch`、`try`、`temporary`（`grep -ri`）。該当する UI は無かった
- 同じ働きに近いのは study の `REC` ボタン。切ると、盤で指した手はサーバーへ送られず、自分の画面にだけ残る `[確定]`
  - 置き場所: study の盤の下の、左のボタン列（`div.study__buttons` の `left-buttons`）。`SYNC` の隣 `[確定]`（`ui/analyse/src/study/studyView.ts` 225–246 行）
  - ボタンの表記は `REC`。ツールチップは「Share changes with spectators and save them on the server」`[確定]`（`studyView.ts` 239–246 行、`translation/source/study.xml` 53 行）
  - 押すと `vm.mode.write` が反転する。投稿権限が無い人には出ない `[確定]`（`studyCtrl.ts` 625–628 行、`studyView.ts` 238 行 `canContribute &&`）
  - 既定のキー: 見つからない `[判定不能]`（`ui/analyse/src/keyboard.ts` の `bind` 一覧に無い）
  - 切った状態で指した手を再読み込みで失うか: `[推定]`。study では IndexedDB に手を保存しないこと（`idbTree.ts` 108 行）と、サーバーへ送らないことから推した。画面では試していない
- 解析画面の外へ出る入口として、メニュー（盤の下の操作列の右端、ハンバーガーのアイコン）に「Board editor」「Continue from here」「Practice with computer」「To study」がある `[確定]`（`ui/analyse/src/view/controls.ts` 54–59 行、`ui/analyse/src/view/actionMenu.ts` 89–149 行）

### Q3. その中でできること

- 手番を渡す（null move）: 盤で入れる手段は無い `[確定]`
  - 盤の手は `parseSan` / 盤の操作から作られ、`chessops` の `parseSan` には `--` を受ける分岐が無い（`chessops` `src/san.ts` 82 行以降）
  - 棋譜の読み込みも同じ `parseSan` を通る（`ui/analyse/src/pgnImport.ts` 20–21 行。解けなければ例外）
  - `--` は表示の側にだけ現れる（`chessops` `src/san.ts` 14 行で `makeSan` が駒の無い手を `--` と書く。`ui/lib/src/ceval/view/main.ts` 461 行で読み筋の表示を `--` で打ち切る）
- 手番を渡した局面の評価: 「Show threat」がある `[確定]`
  - 評価値の欄のボタン（標的のアイコン）。既定のキーは `x` `[確定]`（`ui/lib/src/ceval/view/main.ts` 108–120 行、`ui/analyse/src/keyboard.ts` 68 行）
  - 中身は、今の局面の FEN の手番の欄を相手に書き換え、アンパッサンの欄を消して、エンジンに渡す。棋譜の木には何も足さない `[確定]`（`ui/lib/src/ceval/ctrl.ts` 368–374 行）
  - 王手がかかっている局面ではボタンを隠す `[確定]`（同 `main.ts` 113 行 `hidden: ctrl.getNode().check()`）
- 駒の配置を変える: メニューの「Board editor」（既定のキー `b`）で別のページ（`/editor?fen=…` または `/game/<id>/edit?fen=…`）へ移る `[確定]`（`ui/analyse/src/ctrl.ts` 1083–1091 行、`ui/analyse/src/keyboard.ts` 60 行）
  - 盤面エディタの中に手番の選択（「White to play」「Black to play」）がある `[確定]`（`ui/editor/src/view.ts` 174–195 行、`translation/source/site.xml` 43–44 行）
  - 盤面エディタの中でも評価値が出る（`renderCeval`、`renderPvs`）`[確定]`（`ui/editor/src/view.ts` 173 行）
  - 盤面エディタから「Analysis」で戻ると、`/analysis/<FEN>?color=…` という新しい解析画面になる。URL に載るのは FEN と向きだけで、元の棋譜の手順は持っていかない `[確定]`（`ui/editor/src/ctrl.ts` 395–400 行、`ui/editor/src/view.ts` 312–325 行）
- 盤の向きの反転: メニューの「Flip board」、既定のキー `f` `[確定]`（`actionMenu.ts` 94–105 行、`keyboard.ts` 59 行）。盤面エディタにも「Flip board」がある `[確定]`（`ui/editor/src/view.ts` 300–310 行）

### Q4. 戻り方と、試した手の扱い

- 試すモードが無いので「戻る」操作も無い。足した手は変化として木に残る `[確定]`（Q1 の出典）
- 消すのは手順の木の右クリックのメニュー。「Delete from here」「Promote variation」「Make main line」「Convert to variation」「Copy variation PGN」がある `[確定]`（`ui/analyse/src/treeView/contextMenu.ts` 137–159 行、`translation/source/site.xml` 77–83 行）
- 10手以上またはコメントを含む枝を消すときだけ確認が出る `[確定]`（`ui/analyse/src/ctrl.ts` 636–651 行 `deleteNode`）
- study で `REC` を切って指した手を、あとから記録へ移すボタン: 見つからない `[判定不能]`（`studyCtrl.ts` と `studyView.ts` を `write`、`rec`、`merge` で検索）

### Q5. 元の局面と試した局面の評価値を並べて比べる仕組み

- 解析画面で2つの局面の評価値を並べる表示: 見つからない `[判定不能]`（`ui/analyse/src/` を `compare`、`side`、`diff`、`lock`、`pin` で検索）。評価値は局面ごとに木の節（`node.ceval`）に持ち、移動すると表示が切り替わる `[確定]`（`ctrl.ts` 668 行 `allowedEval`）
- 「Show threat」を入れると、評価値の欄の見出しが「Show threat」に変わり、通常の評価値の代わりに相手の脅威の評価を出す。並べて出すのではない `[確定]`（`ui/lib/src/ceval/view/main.ts` 225–236 行）
- study の「Multiboard」タブは、章ごとの小さな盤に評価値の棒（「Evaluation bars」）を並べる。値はクラウドの評価値の保存にある局面だけ `[確定]`（`ui/analyse/src/study/studyView.ts` 287–292 行、`ui/analyse/src/study/multiBoard.ts` 141–146 行、349–366 行 `cloudEval.getCloudEval(chap.fen)`、`translation/source/study.xml` 56 行）

---

## 2. chess.com（Analysis、Explorer）

### Q1. 記録を見ているときに盤で駒を動かすと何が起きるか

- 解析の盤で指した手は、変化として解析に足される `[確定]`
  - 「play out the alternate moves on the board」、足した手は「automatically be added to the analysis」
  - 出典: https://support.chess.com/en/articles/8648793-how-can-i-add-comments-and-variations-to-games
- 上書きの確認が出るかは書いていない `[判定不能]`（同じページ）
- 終わった対局は「Self-Analysis」で解析の盤へ読み込む。対局の記録そのものではなく、解析の盤に読み込んだもの `[確定]`
  - 「Open the game and click "Self-Analysis" at the bottom of the right sidebar. This loads the game on the Analysis board.」の趣旨
  - 出典: https://support.chess.com/en/articles/8572788-how-can-i-play-the-computer-from-a-custom-position

### Q2. 記録に書かない一時の盤・試すモードがあるか

- 「試すモード」と名の付く機能: 公式ヘルプに見つからない `[判定不能]`
  - 探した場所: support.chess.com
  - 検索語: `setup position`、`self-analysis`、`keyboard shortcuts`、`null move`、`analysis board`
- 解析は「Save」を押すまで保存されない。保存しないと消えるかは書いていない `[確定]`（保存の手順）/`[判定不能]`（保存しない場合）
  - 「click "Save" at the bottom of the analysis tab」、保存先はコレクションか「Copy Shareable Link」
  - 出典: https://support.chess.com/en/articles/8618597-how-do-i-save-an-analysis、https://support.chess.com/en/articles/8648793-how-can-i-add-comments-and-variations-to-games
- 進行中の Daily 対局では、右側の欄の「Analysis」で解析に入り、「Save Analysis」で保存し、「Exit」で対局へ戻る `[確定]`
  - 出典: https://support.chess.com/en/articles/8618597-how-do-i-save-an-analysis
- Game Review の「Retry」は、悪手の局面を再現して最善手を探させる `[確定]`
  - 「Click 'Retry' to replay the position and try to find the best move.」
  - 出典: https://support.chess.com/en/articles/8584089-how-does-game-review-work

### Q3. その中でできること

- 手番を渡す（null move）: 公式ヘルプに記述が見つからない `[判定不能]`
  - 探した場所: support.chess.com（解析の盤、変化とコメント、保存、キーボードの近道、高度な編集の道具の各記事）
  - 検索語: `null move`、`pass`
  - 掲示板には「chess.com の PGN 表示は null move に対応していなかった」という利用者の書き込みがあるが、公式ではないので等級を付けない
- 駒の配置を変える: 解析の盤の「Set Up Position」 `[確定]`
  - 置き場所と入り方: Web は「Learn」>「Analysis」で解析の盤を開き、「Set Up Position」を押す。アプリは「More」>「Analysis」>「Set Up Position」
  - 出典: https://support.chess.com/en/articles/8572788-how-can-i-play-the-computer-from-a-custom-position
  - 中で手番を選べる。「Below the pieces menu, you have the option to select whose turn it is in the drop-down」
  - 出典: https://support.chess.com/en/articles/8583825-how-do-i-use-the-analysis-board
  - 開いている棋譜から Set Up Position に入ったとき、元の棋譜の手順が残るか: 書いていない `[判定不能]`（上の2記事）
- 盤の向きの反転: 「Set Up Position」の中で反転できる（「you can also flip the board」）`[確定]`（https://support.chess.com/en/articles/8583825-how-do-i-use-the-analysis-board）。Game Review では「Reviewing from White's perspective, Black's perspective, or both」の設定がある `[確定]`（https://support.chess.com/en/articles/8584089-how-does-game-review-work）。解析の盤で反転するボタンの名前と既定のキーは公式ヘルプに無い `[判定不能]`（キーボードの近道の記事 https://support.chess.com/en/articles/10319340-what-keyboard-shortcuts-can-i-use は Courses の2件だけ）

### Q4. 戻り方と、試した手の扱い

- 足した変化は右クリックの「Delete Move」で消す。右クリックで「promote the alternate line to a main line」もできる `[確定]`（https://support.chess.com/en/articles/8648793-how-can-i-add-comments-and-variations-to-games）
- 進行中の Daily 対局の解析は「Exit」で対局へ戻る。保存した解析は対局が終わった後に Saved Analysis のページに出る `[確定]`（https://support.chess.com/en/articles/8618597-how-do-i-save-an-analysis）

### Q5. 元の局面と試した局面の評価値を並べて比べる仕組み

- Game Review の「Retry」で正解すると、その手を指していた場合の評価を出す。「If you find the correct move, you'll see what your positional score would have been:」`[確定]`（https://support.chess.com/en/articles/8584089-how-does-game-review-work）
  - 実際に指した手の評価と同じ画面に並ぶかは、文の後が画像で、文字では書いていない `[判定不能]`
- 解析の盤で2つの局面の評価値を並べる機能: 公式ヘルプに見つからない `[判定不能]`（検索語: `compare`、`evaluation`、`analysis board`）

---

## 3. ChessBase（ChessBase 18 のヘルプ）

### Q1. 記録を見ているときに盤で駒を動かすと何が起きるか

- 同じ CB18 のヘルプの中で2通りの記述がある `[確定]`
  - 「Enter moves」: 途中で棋譜と違う手を指すと尋ねる。選択肢は「New variation」「New main line」「Overwrite」「Insert」（https://help.chessbase.com/CBase/18/Eng/enter_moves.htm）
  - 「Variations」: 「The variation dialog pops up less often. If an alternative move is entered in the notation a variation is usually created without a variation dialog being displayed. The variation dialog is displayed if an alternative move to the last move is entered」（https://help.chessbase.com/CBase/18/Eng/variations.htm）
- 修飾キー: Ctrl を押しながら指すと尋ねずに変化、Shift を押しながら指すと尋ねずに上書き `[確定]`（https://help.chessbase.com/CBase/18/Eng/keyboard_board_window.htm「Ctrl + move (mouse) / Make the move a variation without query」「Shift + move (mouse) / Overwrite next move without query」）
- 盤の窓の棋譜はまずメモリにだけあり、「Save」か「Save Game as」でデータベースへ書く `[確定]`（https://help.chessbase.com/CBase/18/Eng/saving_games.htm「When you enter a game it is initially only stored in memory.」）
- Ctrl-S は「Save game」、Ctrl-R は「Replace game」 `[確定]`（https://help.chessbase.com/CBase/18/Eng/keyboard_board_window.htm）

### Q2. 記録に書かない一時の盤・試すモードがあるか

- 「試すモード」と名の付く機能: CB18 のヘルプの目次に見つからない `[判定不能]`
  - 探した場所: https://help.chessbase.com/CBase/18/Eng/eng_content_dyn.html の目次
  - 検索語: `trial`、`try`、`lock`、`compare`、`null`、`threat`、`flip`
- 近い機能として「Trying Out Moves」がある。駒をつかんだままマウスのボタンを離さずにいると、相手の応手の候補を盤に矢印で出す。手は棋譜に入らない `[確定]`（記述: 「Move the white knight from e2 to d4 without letting go of the mouse button. The following information is displayed on the board with arrows」）
  - 出典: https://help.chessbase.com/CBase/18/Eng/trying_out_moves.htm
  - 「棋譜に入らない」は、ボタンを離さない操作であることからの `[推定]`。ページは棋譜への影響を書いていない
- 「Assisted analysis」は、駒をクリックすると行き先の各マスの評価を色で示す。手を指す前の表示 `[確定]`（https://help.chessbase.com/CBase/18/Eng/assisted_analysis.htm「Board window – Analysis menu – Assisted Analysis」）

### Q3. その中でできること

- 手番を渡す（null move）: あり `[確定]`
  - 既定のキー: Ctrl-Alt-0「Enter null move」（https://help.chessbase.com/CBase/18/Eng/keyboard_board_window.htm）
  - メニュー: 「Insert」>「Null Move」。棋譜には `--` と出る（ChessBase 社の記事「ChessBase 18 – Tips for beginners, part 26」 https://en.chessbase.com/post/126140）。ヘルプ本体ではなく社の記事
- 手番を渡した局面の評価: 「Show threat」既定のキー `x` `[確定]`（keyboard_board_window.htm）。エンジンの窓の右クリックにも「Threat : Calculates the "threat" in the current position.」 `[確定]`（https://help.chessbase.com/CBase/18/Eng/engine_window.htm）
- 駒の配置を変える: 「Menu File – New – Position Setup ("S")」。盤の窓から始めると今の局面を出す（「If you start position entry in a board window then the board position will be offered (which you can modify)」）。手番を指定する（「you must specify which side it is to move」）`[確定]`（https://help.chessbase.com/CBase/18/Eng/000007.htm）
  - 元の棋譜との関係: ヘルプに書いていない `[判定不能]`。メニューが「File – New」の下にあることから、新しい棋譜として始まると `[推定]`
- 盤の向きの反転: Ctrl-F「Flip board」 `[確定]`（keyboard_board_window.htm）。メニューは盤の窓の「Board」 `[確定]`（ChessBase 社の記事 https://en.chessbase.com/post/chessbase-18-tips-for-beginners-part-17-choosing-your-board-design）

### Q4. 戻り方と、試した手の扱い

- 試すモードが無いので、戻る操作の記述も無い `[判定不能]`（Q2 と同じ探し方）
- 変化を消す: Ctrl-Y「Delete variation」、Ctrl-Shift-Y「Remove all variations and commentary」、「After deleting or reordering variations」の Ctrl-Z「Undo」 `[確定]`（keyboard_board_window.htm）
- `T`「Takeback move, make next move a variation ("T-Note")」 `[確定]`（keyboard_board_window.htm）
- 棋譜を保存しなければデータベースは変わらない（Q1 の「initially only stored in memory」）`[確定]`

### Q5. 元の局面と試した局面の評価値を並べて比べる仕組み

- 専用の「比べる」機能: ヘルプに見つからない `[判定不能]`（目次の「Find novelty/compare」は名前だけ確認し、中身は開いていない `[未確認]`）
- 部品はある `[確定]`（https://help.chessbase.com/CBase/18/Eng/engine_window.htm）
  - 「Add Kibitzer (Ctrl-L)」でエンジンの窓を足せる
  - 「Lock : Normally the engine follows the board notation. But you can lock it to a specific position, after which it will ignore what happens on the board.」
- エンジンを1つ元の局面に固定し、もう1つを盤に追わせれば2つの評価値が同時に出る、という使い方は `[推定]`（上の2つの記述を組み合わせただけで、ヘルプにその使い方は書いていない）

---

## 4. SCID / SCID vs PC

本家の Scid と、派生の SCID vs PC で答えが違う。分けて書く。

### 4a. SCID vs PC

#### Q1. 記録を見ているときに盤で駒を動かすと何が起きるか

- 手が既にある所で別の手を指すと、窓で尋ねる。ボタンは「Replace Move」「New Main Line」「Add Variation」「Try Variation」「Cancel」 `[確定]`
  - `tcl/main.tcl` 1254–1290 行（`confirmReplaceMove`。`[tr EditTrial]` が「Try Variation」）、`tcl/lang/english.tcl` 73 行と 1307–1313 行
  - 窓の文: 「Move Already Exists. Please Enter Choice. Replace Move will discard all subsequent moves.」（`english.tcl` 1310–1313 行）
  - 「Try Variation」を選ぶと試すモードに入り、その手で置き換える（`main.tcl` 1285 行 `setTrialMode 1; return replace`）
- 尋ねない設定がある。「Options--> Moves--> Ask Before Replacing Moves」を外すと置き換える `[確定]`（マニュアル https://scidvspc.sourceforge.net/doc/Moves.htm、`main.tcl` 1262 行 `if {! $askToReplaceMoves} { return replace }`）
- 同じ手が既にあればその手へ移る。対局の終わりでは尋ねずに新しい変化を作る `[確定]`（Moves.htm）

#### Q2. 記録に書かない一時の盤・試すモードがあるか

- あり。名前は「Trial mode」 `[確定]`
  - マニュアル: 「Trial Mode allows one to make temporary moves and changes to a game.」（https://scidvspc.sourceforge.net/doc/Moves.htm、版の表記は「Updated: Scid vs. PC 4.17 March 2016」）
  - 入口は3つ `[確定]`
    - 主窓の上のボタン列のボタン（ツールチップ「Trial mode」）（`tcl/main.tcl` 356 行、374 行。マニュアル https://scidvspc.sourceforge.net/doc/MainWindow.htm「Start/stop Trial mode [control+space]」）
    - メニュー「Edit」の「Try Variation」（チェックボックス）。説明文は「Start/stop trial mode, for testing an idea on the board」（`tcl/menus.tcl` 232–235 行、`english.tcl` 73–74 行）
    - 既定のキー Control+Space（`menus.tcl` 234 行）
  - 入ると、棋譜の写しを積む（`sc_game push copy`）。ボタンの絵が入った状態の絵に替わる `[確定]`（`main.tcl` 2230–2235 行）
  - 試すモードの間は、保存・Undo・Redo ができない。データベースを切り替えると試すモードを抜ける `[確定]`（Moves.htm「Game Saves, Undo and Redo are disabled in Trial Mode.」「When switching databases - Trial Mode automatically exits.」、`menus.tcl` 1808 行と 1816 行で `$::trialMode` のとき保存の項目を止める）
  - 試すモードの間に既存の手と違う手を指すと、尋ねずに置き換える `[確定]`（`main.tcl` 1263 行 `if {$trialMode} { return replace }`）

#### Q3. その中でできること

- 手番を渡す（null move）: あり `[確定]`
  - 入れ方: 王で相手の王を取る操作、またはキーで `--`（マイナスを2回）（Moves.htm、本家 Scid の `tcl/help/help.tcl` 928–934 行にも同じ文）
  - 試すモードのボタンを右クリックすると、試すモードに入り、null move を1手足す。王手のときは足さない `[確定]`（`main.tcl` 370–371 行「Right-click adds a null move and enters trial mode」、2219–2236 行 `if {$nullMode && ! [sc_pos isCheck]} { sc_move addSan null }`）
  - マニュアルの説明: 「Right-clicking enters Trial Mode, and automatically adds a null move. This is handy to see immediate threats with chess engines.」（Moves.htm）
- 駒の配置を変える: メニュー「Edit」の「Setup Board」（既定のキー Control-B）。説明文は「Set the start position for this game」 `[確定]`（`tcl/menus.tcl` 151 行、`english.tcl` 93–94 行）
  - 入ると、まず今の棋譜を捨てるか確かめる（`::game::ConfirmDiscard`。保存を選べば保存する）。次に試すモードを抜け、新しい棋譜を作り、今の局面をその開始局面にする `[確定]`（`tcl/edit.tcl` 446–468 行 `ConfirmDiscard` → `setTrialMode 0` → `sc_game new` → `sc_game startBoard $origFen`）
  - つまり、試すモードの中から配置を変えると、試すモードは終わり、別の新しい棋譜になる `[確定]`（同上）
  - 「Cancel」で閉じると元の局面へ戻すが、コード中のコメントは「game history has been lost」と書く `[確定]`（`edit.tcl` 389–405 行）
- 盤の向きの反転: ボタン列の「Flip the board [control+f]」 `[確定]`（MainWindow.htm、`main.tcl` 378 行のボタン一覧の `flip`、`english.tcl` 396 行「Flip board」）。試すモードの中で使えないという記述やコードは見つからない `[推定]`（`setTrialMode` と反転の処理に互いの参照が無いことから）

#### Q4. 戻り方と、試した手の扱い

- 試すモードのボタンをもう一度押す（または Control+Space、または「Edit」の「Try Variation」を外す）と抜ける。抜けると試した手は捨て、棋譜を入る前の形に戻す `[確定]`
  - マニュアル: 「Pressing the Trial Mode button a second time ends Trial Mode, and reverts the game to it's original form.」（Moves.htm）
  - コード: 抜けるときは積んだ写しを戻す（`sc_game pop`）（`main.tcl` 2238–2241 行）
- 試した手を変化として元の棋譜に残す操作: 見つからない `[判定不能]`（`main.tcl`、`menus.tcl`、`edit.tcl` を `trial`、`pop`、`merge`、`keep` で検索）

#### Q5. 元の局面と試した局面の評価値を並べて比べる仕組み

- 専用の比べる表示: 見つからない `[判定不能]`（`tcl/tools/analysis.tcl` を `compare`、`diff` で検索）
- 部品はある `[確定]`
  - 解析の窓のボタン「Lock engine to current position」（`tcl/tools/analysis.tcl` 2635–2637 行、`english.tcl` 736 行）
  - 解析の窓は番号付きで複数持てる（`analysis.tcl` 103–106 行が窓ごとに `lockEngine$n`、`lockPos$n`、`lockFen$n` を持つ）
- 1つを元の局面に固定し、もう1つで試すモードの盤を追えば並ぶ、という使い方は `[推定]`（上の部品から推した。マニュアルにその使い方は書いていない。マニュアルの解析の窓のページは開いていない `[未確認]`）

### 4b. Scid（本家、git の先頭）

- Q1: 手が既にある所で指すと、既定で新しい変化として足し、盤の上に「[click to change]」の知らせを出す。クリックで「Undo」「Replace move」「New Main Line」「Add new variation」に切り替えられる `[確定]`（`tcl/main.tcl` 774–795 行 `addMoveEx` の既定 `action "var"`、205–209 行、1199–1206 行、`tcl/lang/english.tcl` 1066–1068 行）
- Q2: 試すモードの処理はコードに無い `[確定]`（`tcl/` と `src/` を `trial` で検索して、ヒットは `tcl/lang/` と `tcl/help/` だけ）。ただしヘルプの本文には「Trial mode」の節と「Try variation from the Edit menu」の記述が残っている `[確定]`（`tcl/help/help.tcl` 874–881 行、`tcl/help/tips.tcl` 157–160 行）
- Q3:
  - null move の入れ方の記述はヘルプにある（王で王を取る、または `--`）`[確定]`（`tcl/help/help.tcl` 928–934 行）。今のコードでその入力が働くかは試していない `[未確認]`
  - 配置を変える: メニュー「Edit」の「Set Up Start Board...」（既定のキー `S`）。説明文は「Set the start position for this game」 `[確定]`（`tcl/menus.tcl` 142 行、`english.tcl` 121–122 行）。適用すると今の棋譜の手をすべて消す `[確定]`（`src/game.h` 247–265 行「Setup the start position from a FEN string and remove all the moves.」）
  - 盤の向きの反転: 「Flip Board」 `[確定]`（`english.tcl` 1662 行、`tcl/main.tcl` 454 行）
- Q4: 試すモードが無いので戻る操作も無い。足した変化は残る `[確定]`（Q1、Q2 の出典）
- Q5: 調べていない `[未確認]`

---

## 5. En Croissant

### Q1. 記録を見ているときに盤で駒を動かすと何が起きるか

- 指した手は、その局面の子として足される（既定は末尾に足す変化。`mainline` 指定のときは先頭に入れて本線にする）。同じ手が既にあればその手へ移る。確認の窓は出ない `[確定]`（`src/state/store/tree.ts` 560–640 行、とくに 619–632 行）
- 手を足すと、棋譜は「保存していない」状態（`dirty`）になる `[確定]`（`tree.ts` 621 行 `state.dirty = true`）
- 保存は盤の横のボタン「Save PGN」（既定のキーは `Ctrl/Cmd+S`）。自動保存の設定もある `[確定]`（`src/components/boards/BoardControls.tsx` 201–209 行、`src/state/keybinds.ts` 18 行、`src/components/boards/BoardAnalysis.tsx` 57–63 行）
- 保存していないタブを閉じると「You have unsaved changes. Do you want to save them before closing?」と尋ね、「Close Without Saving」「Save and Close」を出す `[確定]`（`src/components/tabs/ConfirmChangesModal.tsx` 78–93 行、`src/translation/en-US.json` 722–725 行）

### Q2. 記録に書かない一時の盤・試すモードがあるか

- 無い `[判定不能]`
  - 探した場所: `src/`（`components/boards/`、`components/panels/`、`state/`、`translation/en-US.json`）
  - 検索語: `trial`、`sandbox`、`scratch`、`temporary`、`try`（`grep -ri`）
- 近い入口として、盤の横のボタン「Play from here」がある。押すと、今の局面までの本線だけ（変化・コメントなし）を持った「play」型の新しいタブを作る。元のタブの棋譜は変わらない `[確定]`（`BoardControls.tsx` 74–76 行、86–122 行。`getPGN(..., { variations: false, comments: false, ... })` と `createTab({ tab: { type: "play" } })`、`en-US.json` 33 行）

### Q3. その中でできること

- 手番を渡す（null move）: 入れられない `[確定]`
  - 手を足す処理が、表記が `--` になる手を「invalid move」として捨てる（`tree.ts` 586 行 `if (san === "--") return; // invalid move`）
- 手番を渡した局面の評価: エンジンの欄のボタン（ツールチップ「Check the opponent's threat」）がある `[確定]`
  - 中身は、今の局面の FEN の手番を入れ替えてエンジンに渡す。棋譜の木には何も足さない。王手のときは効かない（`src/components/panels/analysis/BestMoves.tsx` 116 行、135–150 行、187–197 行、`src/utils/chessops.ts` 36–45 行 `swapMove`）
- 駒の配置を変える: 盤の横のボタン「Edit Position」で盤の下に編集の欄を開く。欄の中に手番の選択（「White to move」「Black to move」）がある `[確定]`（`BoardControls.tsx` 191–197 行、`src/components/boards/EditingCard.tsx`、`src/components/panels/info/FenInput.tsx` 112–125 行、`en-US.json` 345 行）
  - 編集で駒を置く・手番を変えると、そのタブの棋譜の木を丸ごと、その局面から始まる新しい木に替える。それまでの手順と変化は消える。確認の窓は出ない `[確定]`（`tree.ts` 115–122 行 `setFen` が `state.root = defaultTree(fen).root; state.position = []`。呼び出し元は `src/components/boards/Board.tsx` 357–368 行、`EditingCard.tsx` 41–44 行、`FenInput.tsx` 120–123 行。いずれも確認を挟まない）
  - 既定のキー: 見つからない `[判定不能]`（`src/state/keybinds.ts` に該当なし）
- 盤の向きの反転: 盤の横のボタン「Flip Board」、既定のキー `f` `[確定]`（`BoardControls.tsx` 209–218 行、`keybinds.ts` 20 行「Swap orientation」）
  - 向きは棋譜のヘッダの `orientation` に入り、PGN に書くときは `Orientation` タグになる `[確定]`（`BoardControls.tsx` 79–84 行、`src/utils/chess.ts` 229 行）

### Q4. 戻り方と、試した手の扱い

- 試すモードが無いので戻る操作も無い。足した手は変化として残る。消すのは既定のキー `Delete`（「Delete move」）`[確定]`（`keybinds.ts` 35 行）
- 「Play from here」で作ったタブは別のタブ。元のタブへはタブを切り替えて戻る `[確定]`（Q2 の出典）。play タブでの手を元のタブへ持ち帰る操作: 見つからない `[判定不能]`（`src/utils/tabs.ts`、`BoardControls.tsx` を `merge`、`import`、`copy` で検索）

### Q5. 元の局面と試した局面の評価値を並べて比べる仕組み

- 見つからない `[判定不能]`（`src/components/` を `compare`、`lock`、`freeze` で検索。`compare` のヒットは駒得の表示 `ShowMaterial.tsx` だけ）
- エンジンの欄の画鋲のボタン（「Pin above notation」）は、欄を棋譜の上に出す表示の置き場の切り替えで、局面を固定するものではない `[確定]`（`BestMoves.tsx` 117–118 行、199–212 行。`currentDetachedEngineAtom` にエンジンの id を入れるだけ）

---

## 比較表

| 問い | Lichess | chess.com | ChessBase 18 | SCID vs PC（本家 Scid） | En Croissant |
| --- | --- | --- | --- | --- | --- |
| Q1 盤で指すと | 変化として木に足す。確認なし | 変化として解析に足す | 既定は変化（最後の手の差し替えだけ窓）。Ctrl で変化・Shift で上書き | 窓で「置き換え／本線／変化／試す」（本家は既定で変化、後から変更） | 変化として木に足す。確認なし |
| Q2 試すモード | 無い。study の `REC` を切ると局所だけ | 公式ヘルプに無い | 無い（つかんだまま応手の矢印を出す機能はある） | 「Trial mode」。ボタン・Edit メニュー・Ctrl+Space（本家はコードから消えた） | 無い（「Play from here」で別タブ） |
| Q3 手番を渡す | 入れられない。「Show threat」（x）で評価だけ | 公式ヘルプに無い | Ctrl-Alt-0 で `--`。「Show threat」（x） | `--` か王で王を取る。試すモードのボタンの右クリックで入って1手パス | 入れられない。「Check the opponent's threat」で評価だけ |
| Q3 配置を変える | 別ページの盤面エディタ。戻ると FEN だけの新しい解析 | 「Set Up Position」。元の棋譜との関係は書いていない | 「Position Setup」（S）。File – New の下 | 「Setup Board」。試すモードを抜け、新しい棋譜を作る | 「Edit Position」。棋譜の木を丸ごと替える |
| Q3 盤の反転 | 「Flip board」（f） | Set Up Position の中と Review の設定 | 「Flip board」（Ctrl-F） | 「Flip the board」（Ctrl+F） | 「Flip Board」（f）。PGN の `Orientation` に入る |
| Q4 戻り方と試した手 | 戻る操作なし。木に残り、右クリックで消す | 右クリックで消す。Daily 対局の解析は「Exit」 | 戻る操作なし。保存しなければ DB は不変 | もう一度押すと抜け、試した手は捨てて元に戻す | 戻る操作なし。Delete で消す。別タブは切り替え |
| Q5 評価値を並べる | 無い。study の Multiboard は章ごとに評価値の棒 | Retry 正解で「指していた場合の評価」 | 専用機能なし。Kibitzer と「Lock」がある | 専用機能なし。「Lock engine to current position」がある | 無い |
