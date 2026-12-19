# チェスの GUI 3つの、画面の領域と操作の置き場（事実のみ）

取得日: **2026-12-19**。規律と証拠の等級は `research/README.md` に従う。方針と評価は書かない。

## 版と取り方

| 対象 | 取り方 | 版 |
| --- | --- | --- |
| Lichess の分析盤（`/analysis`） | ソース（`gh api` でファイルを取得して読んだ） | `lichess-org/lila` `e3d5db6a1e911daca10dcb10c9cd7deeaf802ee1`（2026-12-18 のコミット） |
| En Croissant | ソース（同上。tarball を作業用の一時フォルダに展開して grep） | `franciscoBSalgueiro/en-croissant` `e1cdb3cba0cab1112bc7fe3fe1e8141ea2f56665`（2026-12-18 のコミット、`package.json` 0.16.2） |
| ChessBase 18 | 公式オンラインヘルプ `https://help.chessbase.com/CBase/18/Eng/` の頁を `curl` で取り、HTML からタグを除いた本文を読んだ。補いに開発元のニュースサイトの連載記事を見た | ヘルプの表題は「ChessBase 18」。実機は見ていない |
| 参考: chessops | null の手の扱いを確かめるため1ファイルだけ | `niklasf/chessops` `6e569db89d19c1a6d4cbd151d2c9c6e88f5174f4`（v0.15.2） |

**等級の読み方。** ソースの2つで `[確定]` と書いたものは、その版のソースを読んで確かめたという意味。実行はしていない。ChessBase は閉じた実装なので、ヘルプの文面に書いてあることも `[推定]`（根拠: 公式ヘルプの文面。実機で確かめていない）までとする。

**ライセンス。** lila は AGPL-3.0、En Croissant は GPL-3.0（`LICENSE`）。コードは逐語で載せず、パスと行と事実の要約だけを書く。画面の短い文言は識別のために英語のまま引く。ChessBase は閉じた実装で、著作権は ChessBase GmbH。ヘルプの文言は識別に要る範囲で短く引く。

以下、lila のパスは `ui/` から、En Croissant のパスは `src/` から書く。

---

## 1. Lichess の分析盤

### R1. 領域の一覧と中身

- `[確定]` 分析盤の画面は `main.analyse` の格子で、領域は `board`・`gauge`・`tools`・`controls`・`under`・`side`・`chat`・`uchat`・`kb-move`・`round-training` の名前を持つ（`ui/analyse/css/_layout.scss` 86〜176行）。3列の幅では `side`・`chat` が左、`board` が中央、`gauge` がその右、`tools` が右上、`controls` が右の `tools` の下、`under` が盤の下に並ぶ（同 161〜166行）。1列の幅では `board`→`controls`→`tools`→`side`→`under` の順に縦に積む（同 86〜96行）
- `[確定]` 組み立ては `ui/analyse/src/view/main.ts` 42〜87行。`renderBoard`、評価値の棒（`renderGauge`）、`renderTools`、`renderControls`、`renderUnderboard`、`aside.analyse__side`、チャットの順に置く
- 各領域の中身
  - `[確定]` **board**（`div.analyse__board.main-board`）: 盤と、対局者の帯、駒得の差と時計の帯、成りの選択。盤の上でホイールを回すと手を進め戻す（`ui/analyse/src/view/components.ts` 127〜155行）
  - `[確定]` **tools**（`div.analyse__tools`）: 上から、エンジンの欄（`renderCeval`）、読み筋（`renderPvs`）、手順の一覧（`div.analyse__moves`、木の表示）、分岐の候補（`forkView`）、そして「Learn from your mistakes」「Opening explorer」「Practice with computer」のうち1つ、メニューを開いていればメニュー（`ui/analyse/src/view/tools.ts` 17〜33行）
  - `[確定]` **controls**（`div.analyse__controls`）: 最初・前・次・最後の4つの移動ボタン、定跡の調べ（Book のアイコン、「Opening explorer and tablebase」）、「Practice with computer」の切り替え（2列以上の幅のとき）、メニュー（ハンバーガー、`title` は「Menu」）（`ui/analyse/src/view/controls.ts` 14〜62行）
  - `[確定]` **under**（盤の下）: 自分で開いた分析盤では FEN の入力欄と PGN の入力欄（`ui/analyse/src/view/components.ts` 157〜253行。FEN は172行、PGN は198行）。対局から開いた分析では、サーバが描いた部分（`serverSideUnderboard`）を差し込む（同 157〜165行）
  - `[確定]` **side**（`aside.analyse__side`）: 先読みの手（`forecastView`）、進行中の対局なら「Back to game」（`ui/analyse/src/view/main.ts` 55〜83行）
- `[確定]` **メニュー**（controls のハンバーガーで tools の中に開く。見出しは「Analysis」）の中身: 「Flip board」、「Board editor」、（1列の幅のとき）「Practice with computer」、「Learn from your mistakes」、「Continue from here」、「Study」、「Analysis editor」相当の項目（`i18n.study.analysisEditor`）、「Clear local data」、「Settings」、手順が5手以上あれば「Replay mode」の速さのボタン（`ui/analyse/src/view/actionMenu.ts` 86〜221行）
- `[確定]` サイト全体の上端の帯（サイトのナビゲーション）は分析盤の外の部品で、分析盤の view からは描いていない（`ui/analyse/src/view/main.ts` に該当の呼び出しが無い）。中身は調べていない

### R2. 盤・局面に効く操作の置き場

- `[確定]` **盤の向きの反転**: メニューの「Flip board」（`actionMenu.ts` 96〜106行、ボタンの `title` に「Hotkey: f」）。キー `f`（`ui/analyse/src/keyboard.ts` 59行）。設定の画面のキー一覧にも載る（`ui/analyse/src/view/settingsView.ts` 256行）
- `[確定]` **局面の編集**: メニューの「Board editor」（`actionMenu.ts` 107〜119行）とキー `b`（`keyboard.ts` 60行）。どちらも**別の頁へ移る**リンクで、行き先は自分の分析盤なら `/editor?fen=…&variant=…&color=…`、対局の分析なら `/game/<id>/edit?fen=…`（`ui/analyse/src/ctrl.ts` 1083〜1091行）。進行中の対局では出さない（`actionMenu.ts` 107行の `!ctrl.ongoing`）
- `[確定]` 局面の編集の頁（`ui/editor/src/view.ts`）は、手番の選択（「White plays」「Black plays」に当たる `i18n.site[\`${c}Plays\`]`、172〜196行）、キャスリング、アンパッサン、「Start position」「Clear board」、「Flip board」（310行）、分析盤へ移るリンク「Analysis」（312〜324行）、「Continue from here」（343行）、FEN と URL の欄（363〜416行）を持つ。この頁にもエンジンの欄（`ceval-wrap`）を置く（173行）
- `[確定]` **FEN**: 自分で開いた分析盤では盤の下（under）の FEN の欄。書き換えると `ctrl.changeFen` を呼ぶ（`components.ts` 167〜194行）。PGN の欄も同じ場所（196〜252行）。対局中、または自分で開いた分析盤でないときは出さない（167〜168行）

### R3. エンジンの開始・停止と設定

- `[確定]` エンジンの欄（tools の最上段、`div.ceval`）は、左から入切のスイッチ（`title` は「Toggle local evaluation (L)」）、本体（エンジン名、深さなど）、「Show threat (x)」のボタン、歯車（`title` は「Engine settings」）、進み具合の棒の順（`ui/lib/src/ceval/view/main.ts` 266〜275行、スイッチは279〜288行、歯車は249〜264行）
- `[確定]` キー `l` で入切（`keyboard.ts` 62〜64行）。スペースはエンジンが入っていれば最善手を指し、入っていなければエンジンを入れる（43〜50行）
- `[確定]` 歯車で開くエンジンの設定（`ui/lib/src/ceval/view/settings.ts`）の項目は、エンジンの選択、「Search time」、「Multiple lines」、「Threads」、「Memory」
- `[確定]` 1列の幅（携帯）では、controls にエンジンの切り替えのタブを置き、スイッチと評価値をそこに出す（`controls.ts` 40行、78〜102行）

### R4. 手順を書き換えずに手を試す仕組み、その入口と戻り方

- `[確定]` 分析盤そのものが手を試す場所で、盤で指した手は**今の局面の子として手順の木に足される**（`ctrl.ts` 593〜596行、606〜618行の `addNodeLocally` → `addNode`）。対局の本譜の線は `gamePath` として別に持つ（255行）。足した手と解析はブラウザに保存され、メニューの「Clear local data」で消す（`actionMenu.ts` 164〜175行）
- `[確定]` 手順の一覧の右クリックのメニューに、「Promote variation」「Make main line」「Force variation」「Copy … PGN」「Delete from here」などがある（`ui/analyse/src/treeView/contextMenu.ts` 130〜160行）
- `[確定]` **Practice with computer**（局面からエンジンと指し合う）: 入口は controls の的のアイコン（2列以上、`controls.ts` 52行・64〜76行）か、1列ではメニューの項目（`actionMenu.ts` 120〜126行）。入ると tools の下段に「Practice with computer」の箱が出て、指した手の評価を言う（`ui/analyse/src/practice/practiceView.ts` 106〜135行）。この間も手は同じ木に足される（`ctrl.ts` 593〜596行）。別の局面へ移ると「You browsed away」と「Resume practice」を出す（`practiceView.ts` 37〜39行）。抜けるのは同じ的のアイコンを押し直す（`controls.ts` 133行の `togglePractice`）
- `[確定]` **Learn from your mistakes**: メニューの項目（`actionMenu.ts` 127〜132行）。対局の全体の解析があるときだけ出す（90行）
- `[確定]` **Continue from here**: メニューの項目で、ダイアログから「Play against computer」「Challenge a friend」へ移る。どちらも別の頁へのリンク（`actionMenu.ts` 133〜149行、192〜218行）
- `[確定]` 中継（relay）で最新の手から離れていると、tools に「Back to live move」のボタンを出す（`tools.ts` 48〜65行）。一般の分析盤には「試す前の局面へ戻る」専用の操作は無い。探した場所: `view/controls.ts`、`view/tools.ts`、`view/actionMenu.ts`、`keyboard.ts` の全てのボタンとキー

### R5. 手番を渡す操作

- `[確定]` **「Show threat」** が在る。置き場は**エンジンの欄の中**（スイッチと歯車のあいだ）のボタン（的のアイコン、`ui/lib/src/ceval/view/main.ts` 109〜120行、271行）と、キー `x`（`keyboard.ts` 68行）
- `[確定]` 中身は、今の局面の FEN の手番を反対にし、アンパッサンを消した局面をエンジンに読ませる（`ui/lib/src/ceval/ctrl.ts` 368〜373行）。**手順の木には何も足さない**。読み筋は「脅威」として出し、欄の見出しは「Show threat」に替わる（`ceval/view/main.ts` 217〜235行）
- `[確定]` 効く条件: 王手がかかっているときは押せず、ボタンも隠す（`ctrl.ts` 882〜885行、`ceval/view/main.ts` 113行）。エンジンが切れていると効かない（`ctrl.ts` 885行）。入れると Practice を抜ける（887行）。**別の局面へ移ると切れる**（`ctrl.ts` 436行。`jump` の中で `threatMode(false)`）
- `[推定]` 手順の一覧に null の手（`--`）を入れる手段は無い。根拠: PGN の読み込みは各手を chessops の `parseSan` に通し、通らなければ例外にする（`ui/analyse/src/pgnImport.ts` 12〜28行）。chessops v0.15.2 の `parseSan` は `--` に当たる型を持たない（`src/san.ts` 82〜125行）。lila が実際に使う chessops の版は確かめていない
- `[確定]` 局面の編集の頁には手番の選択がある（R2）。これは局面を作り直す操作で、分析盤の木とは別の頁

### R6. 同じ領域が状態で中身を替えるか

- `[確定]` 替える。tools の下段は「Learn from your mistakes」「Opening explorer」「Practice with computer」のどれか1つ（`tools.ts` 31行）。メニューも tools の中に開く（32行）。どれが開いているかは `main` の属性 `data-active-tool` と `data-active-mode` に出す（`components.ts` 93〜96行）
- `[確定]` Practice の間は読み筋（`renderPvs`）を出さない（`tools.ts` 22〜26行）。Show threat の間はエンジンの欄の見出しと読み筋が脅威のものに替わる（R5）
- `[確定]` スタディ（study）と中継（relay）では、画面全体を別の view に替える（`main.ts` 36〜38行）。対局中の分析（`ongoing`）では、局面の編集・Practice・FEN と PGN の欄を出さない（`actionMenu.ts` 107行、`controls.ts` 52行、`components.ts` 168行）
- `[確定]` 幅で並びを替える（R1 の格子）。1列では controls にエンジンのタブが入る（R3）

---

## 2. En Croissant

### R1. 領域の一覧と中身

- `[確定]` アプリの外枠は Mantine の `AppShell` で、左の **Sidebar**（幅 3rem）と本体（`AppShell.Main`）を持つ。Windows と Linux で OS の枠を使わないときだけ、上に独自の **TopBar**（窓のボタンとメニュー）を出す（`src/routes/__root.tsx` 408〜450行）。macOS などでは OS のメニューを使う（同 376〜386行）
- `[確定]` **Sidebar** はページの切り替えだけを持つ。「Board」「User」「Files」「Databases」「Engines」、下端に「Settings」（`src/components/Sidebar.tsx` 41〜49行、68行）
- `[確定]` **メニュー**（`__root.tsx` 256〜360行）: File（New Tab、Open File、Exit）、Edit（macOS のみ）、View（Toggle Sidebar、Toggle Tab Bar、Reload、Toggle Fullscreen）、Help（Documentation、Clear Saved Data、Open Logs、Check for Updates、About）。**盤・局面・エンジンの項目は無い**
- `[確定]` 「Board」のページは上に**タブの帯**（盤ごとのタブ、ドラッグで並べ替え、＋で新しいタブ）を持つ（`src/components/tabs/BoardsPage.tsx` 199〜290行）。タブの種類は `new`・`play`・`analysis`・`puzzles`（`src/utils/tabs.ts` 63行）
- `[確定]` タブの中は `react-mosaic-component` の区画で、既定は左に `left`、右を上下に分けて `topRight` と `bottomRight`。幅が 850px 未満なら `left` と `topRight` の上下2つ（`BoardsPage.tsx` 329〜344行、357行）。区画の分け方は保存される（346〜352行）
- 分析のタブ（`src/components/boards/BoardAnalysis.tsx` 215〜311行）の区画の中身
  - `[確定]` **left**: 盤（`Board`）。盤の上下に対局者の帯（名前とレーティング）、駒得、時計。盤の左に評価値の棒（閉じられる）（`src/components/boards/Board.tsx` 386〜631行、評価値の棒は452〜472行）
  - `[確定]` **topRight**: タブの帯。「Practice」（レパートリーのときだけ）、「Analysis」、「Database」、「Annotate」、「Info」。狭い幅では先頭に「Moves」が足される（`BoardAnalysis.tsx` 256〜279行）
  - `[確定]` **bottomRight**: 手順の一覧の欄。上から、ピン留めしたエンジンの1行（`DetachedEval`）、手順の一覧（`GameNotation`）とその上端の帯、移動ボタン（`MoveControls`）（同 189〜213行、305〜309行）
- `[確定]` 手順の一覧の上端の帯（`GameNotation` の `topBar`）は、手順の隠す／出す、表の形との切り替え、コメントの隠す／出す、変化の隠す／出す（`src/components/common/GameNotation.tsx` 204〜220行）と、**盤の操作の列**（`BoardControls`）を持つ **`[反証]`（2026-12-19、別の目の確認）: `BoardControls` は上端の帯でなく、手順の一覧の左端の縦の列に描かれる（`BoardAnalysis.tsx` が `GameNotation` に `controls` として渡し、`GameNotation.tsx` が横並びの左端の列に置く。上端の帯 `NotationHeader` に Flip Board は無い）。**
- `[確定]` 盤の操作の列（`src/components/boards/BoardControls.tsx` 150〜220行）: 「Take Snapshot」、（対局のとき）「Take Back」、「Play from here」／「Analyze game」（タブの種類による）、「Clear Drawings」、「Edit Position」、「Save PGN」、「Flip Board」
- `[確定]` 新しいタブの初めの画面（`new`）は「Play Chess」「Analysis Board」「New Repertoire」「Import Game」「Puzzles」のカードと、最近のファイル（`src/components/tabs/NewTabHome.tsx` 191〜285行）

### R2. 盤・局面に効く操作の置き場

- `[確定]` **盤の向きの反転**: 手順の一覧の上端の帯にある（**`[反証]`: 実際は左端の縦の列。上の行の注**）「Flip Board」（`BoardControls.tsx` 210〜217行）。キー `f`（`src/state/keybinds.ts` 20行、`SWAP_ORIENTATION`）。向きは棋譜のヘッダの `orientation` として持つ（`BoardControls.tsx` 79〜84行）
- `[確定]` **局面の編集**: 同じ帯の「Edit Position」で入切する（`BoardControls.tsx` 191〜197行）。入ると **bottomRight の手順の一覧が編集のカード（`EditingCard`）に替わる**（`BoardAnalysis.tsx` 189〜196行）。カードは閉じるボタン、FEN の欄と局面の設定、駒の一覧を持つ（`src/components/boards/EditingCard.tsx` 27〜44行）。局面の設定は「Start」「Empty」、手番の選択（「White to move」「Black to move」）、両者のキャスリング（`src/components/panels/info/FenInput.tsx` 104〜150行）
- `[確定]` 編集のカードで局面を変えると、`setFen` が**手順の木を新しい局面を根にした木に置き換える**（`src/state/store/tree.ts` 115〜122行）。手番の選択もこの経路を通る（`FenInput.tsx` 122行）
- `[確定]` **FEN**: topRight の「Info」タブに FEN の欄（`FenSearch`、候補の一覧つき）と PGN の欄がある（`src/components/panels/info/InfoPanel.tsx` 72〜73行）。FEN を確定するとヘッダの `fen` を書き換え、根の局面と違えば木を置き換える（`FenSearch.tsx` 24〜39行、`tree.ts` 474〜484行）

### R3. エンジンの開始・停止と設定

- `[確定]` topRight の「Analysis」タブの中に、さらに「Engines」「Report」「Logs」の小さなタブがある（`src/components/panels/analysis/AnalysisPanel.tsx` 102〜106行）
- `[確定]` 「Engines」の上段に、**全てのエンジンを一度に動かす／止める**ボタンと各エンジンの要約（同 133〜145行）。キーは `ctrl+a`（`keybinds.ts` 53行、`BoardAnalysis.tsx` 178〜184行）
- `[確定]` エンジンごとの行（`BestMoves`）の見出しに、そのエンジンの再生／一時停止のボタン（`src/components/panels/analysis/BestMoves.tsx` 163〜175行）、「Check the opponent's threat」（187〜197行）、「Pin above notation」（199〜212行）、歯車（213〜216行）、並べ替えの取っ手を置く。歯車でその行の下に設定（`EngineSettingsForm`: 読み筋の数、スレッド数、ハッシュの大きさ、「Kill engine」、「Sync globally」、詳しい設定）を開く（`BestMoves.tsx` 230〜238行、`EngineSettingsForm.tsx` 75〜210行）
- `[確定]` 欄の下端に「Manage Engines」（`/engines` のページへ移る）と、読み込むエンジンを選ぶ小窓（`EngineSelection`）（`AnalysisPanel.tsx` 218〜239行）。エンジンの登録そのものは Sidebar の「Engines」のページ

### R4. 手順を書き換えずに手を試す仕組み、その入口と戻り方

- `[確定]` 分析のタブで盤で指した手は、同じ手が子に無ければ**今の局面の子として足し**、棋譜を「変更あり」（`dirty`）にする。既にある手なら、その手へ移るだけ（`tree.ts` 611〜640行）。本譜を写した一時の盤のような別の盤は無い。探した場所: `src/components/boards/`、`src/components/tabs/`、`src/state/store/tree.ts`、`src/state/atoms.ts`
- `[確定]` 「Play from here」（盤の操作の列）は、**今の局面までの手だけ**（変化とコメントを除く）を持つ新しい `play` のタブを作る。元の分析のタブは残る（`BoardControls.tsx` 86〜115行）。`play` のタブでは同じボタンが「Analyze game」になり、そのタブを分析の種類に変える（87〜90行）
- `[確定]` 「Practice」（レパートリーのファイルのときだけ topRight に出る）には「Train」「Build」の小さなタブがあり（`src/components/panels/practice/PracticePanel.tsx` 318〜319行）、練習中は決めた局面より先へ進めない（`tree.ts` 124〜130行の `practicePath`）
- `[確定]` 試した後に元の局面へ戻す専用の操作は無い。戻るのは手順の一覧と移動ボタン（`MoveControls`）とキー（`keybinds.ts` 22〜34行）。足した手は「Delete move」（キー `delete`、35行）で消す

### R5. 手番を渡す操作

- `[確定]` **「Check the opponent's threat」** が在る。置き場は topRight の「Analysis」タブの、**エンジンごとの行の見出し**のボタン（`BestMoves.tsx` 187〜197行）。エンジンが止まっていると押せない（191行）。キーは割り当てていない（`keybinds.ts` に該当が無い）
- `[確定]` 中身は、今の局面の FEN の手番だけを反対にした局面を、そのエンジンに読ませる（`BestMoves.tsx` 135〜150行、`src/utils/chessops.ts` 36〜45行の `swapMove`）。王手のときは効かない（135行）。**手順の木には何も足さない**
- `[確定]` 入切の状態はタブごとに1つで（`src/state/atoms.ts` 413〜414行）、全てのエンジンの行とピン留めの1行が同じ状態を読む（`BestMoves.tsx` 116行、`DetachedEval.tsx` 61行、`EvalListener.tsx` 34行）。局面を移っても切る処理は無い（`currentThreatAtom` に書くのは `BestMoves.tsx` 190行だけ）
- `[確定]` 盤で null の手を指すことはできない。手を足す関数は SAN が `--` になる手を捨てる（`tree.ts` 586行）
- `[確定]` 局面の編集のカードには手番の選択がある（R2）。木を置き換える操作

### R6. 同じ領域が状態で中身を替えるか

- `[確定]` 替える。タブの種類（`new`・`play`・`analysis`・`puzzles`）で、同じ区画（`left`・`topRight`・`bottomRight`）に置く部品が替わる（`BoardsPage.tsx` 382〜416行）。対局のタブの topRight は相手の設定と「Start game」（`src/components/boards/BoardGame.tsx` 615〜741行）
- `[確定]` 局面の編集中は bottomRight の手順の一覧が編集のカードに替わる（`BoardAnalysis.tsx` 189〜196行。対局のタブでも同じ、`BoardGame.tsx` 790〜814行）
- `[確定]` topRight のタブの並びは条件で増える（レパートリーなら「Practice」、狭い幅なら「Moves」。`BoardAnalysis.tsx` 257〜266行）
- `[確定]` 盤の操作の列の中身もタブの種類で替わる（「Play from here」と「Analyze game」、対局のときの「Take Back」。`BoardControls.tsx` 74〜76行、164行）

---

## 3. ChessBase 18

見た頁（いずれも 2026-12-19 に取得）:

- P1 盤の窓: https://help.chessbase.com/CBase/18/Eng/board_window.htm
- P2 盤の窓のキー: https://help.chessbase.com/CBase/18/Eng/keyboard_board_window.htm
- P3 エンジンの窓: https://help.chessbase.com/CBase/18/Eng/engine_window.htm
- P4 解析のエンジン: https://help.chessbase.com/CBase/18/Eng/engine.htm
- P5 エンジンの読み込み: https://help.chessbase.com/CBase/18/Eng/load_engine.htm
- P6 局面の入力: https://help.chessbase.com/CBase/18/Eng/000007.htm
- P7 手の入力: https://help.chessbase.com/CBase/18/Eng/enter_moves.htm
- P8 変化: https://help.chessbase.com/CBase/18/Eng/variations.htm
- P9 手を試す: https://help.chessbase.com/CBase/18/Eng/trying_out_moves.htm
- P10 Assisted analysis: https://help.chessbase.com/CBase/18/Eng/assisted_analysis.htm
- P11 Threat Animation: https://help.chessbase.com/CBase/18/Eng/threat_animation.htm
- P12 窓の並べ替え: https://help.chessbase.com/CBase/18/Eng/rearranging_windows.htm
- P13 リボン: https://help.chessbase.com/CBase/18/Eng/user_concept_with_ribbons.htm と https://help.chessbase.com/CBase/18/Eng/the_menu_bands.htm
- P14 手順の欄のツールバー: https://help.chessbase.com/CBase/18/Eng/notation_window_toolbar.htm
- P15 目次: https://help.chessbase.com/CBase/18/Eng/eng_content_dyn.html
- B1 開発元のニュースサイトの連載（Stefan Liebig、2025-08-10）「ChessBase 18 – Tips for beginners, part 26: Null moves」: https://en.chessbase.com/post/126140
- B2 同連載 part 15（2025-05-25）「Setting up and analysing positions」: https://en.chessbase.com/post/chessbase-18-tips-for-beginners-part-15-setting-up-and-analysing-positions

ヘルプの画面写真の中身は読めていない。リボンのタブとその中のボタンの全体は、ヘルプの本文には書かれていない（P13 は「Home」「Reports」「Maintenance」を例に挙げるだけ）。

### R1. 領域の一覧と中身

- `[推定]` ChessBase は窓を複数持つ作りで、データベースの窓と**盤の窓**（Board window）が別の窓。データベースの窓のリボン「Board」か Ctrl-N で新しい盤の窓を開く（P7）。根拠: 公式ヘルプの文面
- `[推定]` 盤の窓は「pane」の集まりで、各 pane は「View」のメニューで出し入れし、並べ替えられる（P1）。挙がっている pane: Board、Notation（Ctrl-Alt-N。6つのタブ: full notation、table notation、score sheet、training notation、book、reference）、Players Photos、Extra Book Pane、Best Book Lines、Reference search、LiveBook、Reference database、Online database、Search result、Chess Media System、Engines（エンジンの窓）、Plans（P1）
- `[推定]` pane はドラッグで好きな位置へ寄せて付けられ、並びは「Window – Layout – Save」で保存する（P12）。「View」で用意された並びを読み込む（P1）
- `[推定]` 窓の上端にリボン（タブを押すとツールバーが開く）とクイックアクセスツールバー、左上にファイルのメニューがある。リボンは Normal、Minimized、Simplified に切り替えられる（P13）。ヘルプ本文に出てくる盤の窓のリボン／メニューの名前は「Home」（P4 の「Home - Default Kibitzer」、P14 の「Home –> Undo」）、「Insert」（P8 の「Insert – Variations」）、「Analysis」（P10 の「Analysis menu – Assisted Analysis」）、「Start」（P10 の「Start menu – Input mode」）、「View」、「Window」（P1）
- `[推定]` 盤の下に「express retraction」のボタンがある（P7）
- `[推定]` エンジン用のリボンが右側のツールバーにある（P4「a Ribbon for the engine in the tool bar (right)」）。中身は書かれていない

### R2. 盤・局面に効く操作の置き場

- `[推定]` **盤の向きの反転**: キー Ctrl-F（P2）。局面の入力の窓にも「Flip board」のボタンがある（P6）。盤の窓のどのリボンにあるかは、ヘルプ本文に書かれていない（`[判定不能]`。試した語: 「Flip board」で P1・P13・P14 と目次 P15 を探した。検索エンジンで `help.chessbase.com CBase 18 "Flip board" board window menu`）
- `[推定]` **局面の入力**: 「File – New – Position Setup」とキー「S」（P6）。開くのは「position input window」で、駒の一覧から置く、「Reset」「Clear board」「Take board」（今の盤を取り込む）、「Flip board」、手番・キャスリング・アンパッサン・手数の指定、「Paste ASCII」「Paste FEN」「Copy ASCII」「Copy FEN」を持つ（P6）。盤の窓から開くと、その盤の局面を初めに出す（P6）
- `[推定]` 局面を入力したときに今の棋譜がどうなるかは、ヘルプ本文に書かれていない（P6）。B2 は、局面を開いた状態で「s」を押すと、それまでの解析を保存するか尋ねると書く
- `[推定]` **FEN**: 局面の入力の窓の「Paste FEN」「Copy FEN」（P6）。盤の窓に常に出る FEN の欄があるかは、ヘルプ本文に書かれていない

### R3. エンジンの開始・停止と設定

- `[推定]` 開始: 「Home - Default Kibitzer」で pane を開く、Ctrl-K で解析のエンジンを足す、Alt-F2 で既定のエンジンを始める（P4）。P3 の冒頭は「Add default engine (Alt-F2) – Add Kibitzer (Ctrl-L)」と書き、**Ctrl-K と Ctrl-L で頁どうしが食い違う**。P1 は「Window」のメニューから既定のエンジンか、入れてあるエンジンを選べると書く
- `[推定]` 停止: Alt-F2 は「Start/stop the default analysis engine」（P2）。エンジンの窓の上端の行に「stop engine」がある（P3）。右クリックのメニューの「Close」で窓を閉じエンジンを終える（P3）
- `[推定]` エンジンの窓（P3）: 上端の行にエンジン名、調べている手、停止、読み筋の数を増減する「+」「–」。右クリックのメニューに Engine（選ぶ）、Lock（今の局面に固定）、Increase/Decrease number of lines、Next best、**Threat**、Clip analysis、Copy to notation（Ctrl-Space）、Scroll main line、Extra search information、Scroll new moves only、**Variation board**（読み筋を並べる小さな盤）、Choose font、**Properties**（エンジンの設定）、Close
- `[推定]` 読み込みの窓は「Add Kibitzer」で開き、「Advanced」の下に「Engine parameters」、ハッシュの大きさなどを持つ（P5）

### R4. 手順を書き換えずに手を試す仕組み、その入口と戻り方

- `[推定]` 手を試す場所は盤の窓の手順そのもの。本譜と違う手を指すと、問い合わせの窓で「New variation」「New main line」「Overwrite」「Insert」を選ぶ（P7）。最近の版では、多くの場合問い合わせなしに変化として足し、最後の手の代わりを入れたときだけ問い合わせる（P8）。T（手を戻して変化を始める）、Ctrl を押しながら指す（変化）、Shift を押しながら指す（上書き）（P2、P7）
- `[推定]` 変化の操作は「Insert – Variations」のメニューにまとまる: Enter variation、End variation（本線へ戻る）、Delete variations、Promote variation、Exchange moves、Insert into game、Reorder variations、Cleanup variations（P8）。削除と昇格は Ctrl-Z で戻せる（P8、P2）
- `[推定]` **Trying Out Moves**: 手を指すときにマウスのボタンを押したまま止めると、相手の応じ手の見込みを盤の矢印で出す（P9）。手順には書かない（P9 の例の範囲。書かないと明言はしていない）
- `[推定]` エンジンの窓の **Lock** で、エンジンを今の局面に固定したまま盤の別の局面へ移れる（P3、P4）。**Variation board** はエンジンの読み筋を小さな盤で並べる（P3）
- `[推定]` 本譜を写した別の一時の盤に入り、抜けて戻る専用の操作は、ヘルプ本文には見当たらない。探した場所: 目次 P15 の「Engines and Analysis」「Training」「Position Setup and Entry」の各頁の題、本文を読んだ P1〜P14。試した語: 「Trying Out Moves」「Variation board」「Lock」「new board」「explore」（`[判定不能]` として扱う）

### R5. 手番を渡す操作

- `[推定]` **null の手**が在る。キー Ctrl-Alt-0「Enter null move」（P2）。B1 は「Insert」のメニューの「Null Move」と書き、手順には「--」と出ると書く。**手順の木に手として入る**（B1）。メニューの置き場はヘルプ本文では確かめられていない
- `[推定]` **Threat**（脅威）: エンジンの窓の右クリックのメニューの「Threat」（「Calculates the "threat" in the current position」、P3）と、キー x「Show threat」（P2）。手順に書くかどうかは書かれていない
- `[推定]` **Threat Animation**: 盤の上に最も強い脅威を矢印で出す（P11）。入れ方は「options」の中としか書かれていない（P11）
- `[推定]` 局面の入力の窓に手番の指定がある（P6）

### R6. 同じ領域が状態で中身を替えるか

- `[推定]` 盤の窓の pane は利用者が出し入れし、用意された並びを「View」で読み込む（P1）。状態に合わせて自動で中身を替えるかは、ヘルプ本文に書かれていない
- `[推定]` Notation の pane は6つのタブを持ち、その1つが training notation（P1）
- `[推定]` 局面の入力は盤の窓の外の別の窓で行う（P6 の「position input window」）
- `[推定]` 「Input mode」（速く棋譜を入れる入力の形）は「Start」のリボンにあり、Assisted analysis とは併用できない（P10、P7）

---

## 比較表（行: 問い、列: 対象）

| 問い | Lichess の分析盤 | En Croissant | ChessBase 18 |
| --- | --- | --- | --- |
| R1 領域 | 盤・評価値の棒・tools（エンジンの欄＋読み筋＋手順の一覧＋下段の道具＋メニュー）・controls（移動ボタンと道具の切り替え）・盤の下（FEN と PGN）・side・チャット | Sidebar（ページの切り替え）・タブの帯・タブの中の区画3つ（盤／右上のタブの帯／右下の手順の一覧）。OS のメニューに盤の項目は無い | 窓が複数（データベースの窓・盤の窓）。盤の窓は pane の集まり（Board・Notation・Engines ほか）とリボン |
| R2 盤・局面の操作 | 反転と局面の編集は controls のメニューと単キー（f、b）。局面の編集は**別の頁**。FEN は盤の下 | 反転と局面の編集は**手順の一覧の上端の帯**。局面の編集は手順の一覧を編集のカードに差し替える。FEN は右上の Info タブ | 反転は Ctrl-F（リボンの位置は判定不能）。局面の入力は File – New – Position Setup か S で**別の窓** |
| R3 エンジン | tools の最上段のエンジンの欄に入切・Show threat・歯車。キー l | 右上の Analysis タブ。全体の入切と、エンジンごとの行に入切・threat・歯車。登録は Sidebar の Engines | Home - Default Kibitzer、Ctrl-K（Ctrl-L とも）、Alt-F2。設定はエンジンの窓の右クリックの Properties |
| R4 手を試す | 分析盤の木に変化として足す。Practice with computer は controls の的のアイコンで出入り。戻る専用の操作は無い | 分析のタブの木に変化として足す。Play from here は**新しいタブ**を作る。戻る専用の操作は無い | 手順に変化として足す（問い合わせの窓と T・Ctrl・Shift）。Insert – Variations。エンジンの Lock と Variation board |
| R5 手番を渡す | **Show threat**: エンジンの欄のボタンとキー x。木に足さない。局面を移ると切れる | **Check the opponent's threat**: エンジンごとの行のボタン。キー無し。木に足さない。局面を移っても切れない | **null の手**（Ctrl-Alt-0、Insert のメニュー）は手順に `--` として入る。**Threat** はエンジンの窓の右クリックとキー x |
| R6 状態での入れ替え | tools の下段が道具ごとに替わる。スタディと中継は画面ごと替わる | タブの種類で区画の中身が替わる。局面の編集で手順の一覧が替わる | pane は利用者が出し入れ。自動の入れ替えは書かれていない。局面の入力は別の窓 |

---

## `[確定]` でない主張の一覧

| 主張 | 等級 | 根拠と残る穴 |
| --- | --- | --- |
| Lichess の分析盤の木に null の手を入れる手段は無い | `[推定]` | PGN の読み込みが chessops の `parseSan` を通し、v0.15.2 の `parseSan` は `--` を受けない。lila が使う chessops の版は確かめていない。盤の上で null の手を指す口は、見た view とキーの中に無い |
| ChessBase の R1〜R6 の全て | `[推定]` | 公式ヘルプの文面（P1〜P15）と開発元の記事（B1・B2）。実機は見ていない。ヘルプの画面写真は読めていない |
| ChessBase の盤の窓のリボンのタブの全体 | `[判定不能]` | 本文に出る名前は Home・Insert・Analysis・Start・View・Window だけ。試した語: 目次 P15 と P13 の本文。「the menu bands」は Normal・Minimized・Simplified しか書かない |
| ChessBase の「Flip board」のリボン上の位置 | `[判定不能]` | キー Ctrl-F だけが本文にある。試した語は R2 に書いた |
| ChessBase で エンジンを足すキー（Ctrl-K か Ctrl-L か） | `[判定不能]` | P4 は Ctrl-K、P3 は「Add Kibitzer (Ctrl-L)」。頁どうしで食い違う |
| ChessBase の null の手のメニューの置き場が「Insert」 | `[推定]` | 開発元のニュースサイトの記事（B1）だけが根拠。ヘルプの本文では見つからなかった。サポートの知識ベースの記事（`en.chessbase.com/support-kb/content/details/1986`）は転送が繰り返して開けなかった |
| ChessBase に本譜を写した一時の盤へ入る専用の操作は無い | `[判定不能]` | ヘルプの目次と本文の範囲では見当たらない。リボンの画面写真は読めていない |
| ChessBase で局面を入力したときに今の棋譜がどうなるか | `[判定不能]` | P6 に書かれていない。B2 は保存を尋ねると書く |
| ChessBase の Trying Out Moves が手順を書き換えない | `[推定]` | P9 は矢印を出すとだけ書き、書き換えないとは明言していない |

## 調べていないこと

- Lichess のサイト全体の上端の帯の中身、スタディ（study）の画面の領域
- En Croissant の `puzzles` のタブ、データベースのページ
- ChessBase の実機、リボンの画面写真、Fritz など同じ会社の他製品のヘルプ
