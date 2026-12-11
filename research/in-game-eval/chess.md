# チェスの GUI が対局の最中にエンジンの思考をどう見せるか（2026-12-12）

方針は書かない。規律と等級は `research/README.md`、版とライセンスは同じディレクトリの `README.md`。
問いの記号（E1〜E7）は `README.md` の「問い」。どれも実機では確かめていない。

## lichess

版は `e428821cab97`。

- **E1** コンピュータとの対局の画面（`ui/round`）は評価値も読み筋も出さない。`ui/round` で `ceval` に当たるのは `cevalSub.ts` と `ctrl.ts` の import だけ [確定]。解析の画面も、対局の最中はエンジンを動かせない（`ui/analyse/src/ctrl.ts` の `isCevalAllowed`、`!this.ongoing && … !playable(this.data)`）[確定]
- **E2** 対局の最中は該当なし。終局後は解析の画面の下の欄で、「computer-analysis」の枠に評価値のグラフ、「move-times」の枠に消費時間のグラフ [確定] `ui/analyse/src/serverSideUnderboard.ts`
- **E3** 対局の最中は描かない [確定]（E1 と同じ根拠）。終局後のグラフ（`ui/chart/src/acpl.ts`）[確定]:
  - 縦軸は勝ちの見込みで、常に白から見る（`winningChances.povChances('white', …)`）
  - 評価値は ±1000 で切る。詰みは (21−min(10,|手数|))×100 に換える（`ui/lib/src/ceval/winningChances.ts`）
  - 軸の幅は ±1.05（`ui/chart/src/index.ts` の `chartYMax`）
  - 線は1本で、サーバの解析の値を描く。Blunder・Mistake・Inaccuracy は記号を色分けした点にする（`glyphProperties`）
- **E4** 人と指しているときは、他のタブのエンジンに止めの合図を送り（`ceval.pullThePlug`）、他のタブが同じ局面を解析していればサーバへ報告する。コンピュータが相手のときは何もしない（コメント「allow everyone to cheat against the AI」）[確定] `ui/round/src/cevalSub.ts` の `subscribe`
- **E5** 相手の Stockfish の評価値は対局の画面に出ない。見せる設定は見つからない [推定]（根拠は E1 の検索だけ。確信度 75）
- **E6** 消費時間のグラフ（`ui/chart/src/movetime.ts`）は解析の画面にあり、対局の画面には無い（`path:ui/round` で `movetime` を検索して0件）[確定]
- **E7** PGN を書き出すとき、解析の評価値を `[%eval]` として時計の `[%clk]` と同じコメントに入れる [確定] `modules/analyse/src/main/Annotator.scala` の `addEvals`。開き直したとき、コメントの `[%eval]` からグラフには戻らない [推定]（`modules/study/src/main/StudyPgnImport.scala` と `CommentParser.scala` は clk と emt を読むが、`eval` を検索して0件。確信度 70）

## chess.com

公式ヘルプだけ。頁の番号は `https://support.chess.com/en/articles/<番号>`。

- **E1** ボットとの対局を始める前の Options で次を選べる: Evaluation Bar「See what side is winning」、Engine「See what the computer is thinking」、Threat Arrows、Suggestion Arrows、Move Feedback、ヒントと待った。助けを使うほど王冠が減る [確定] 8614091。対局の途中に変えられるかは書かれていない [判定不能]
- **E2** 評価値のバーの位置は文章に無い [判定不能]（頁の本文を読んだ）
- **E3** 対局の最中のグラフは [判定不能]（検索語 `evaluation bar play computer`）。終局後の Game Review に、どちらが優勢だったかのグラフがある [確定] 8584089。値は＋なら白の優勢で、単位はポーン [確定] 8379354
- **E4** 人との対局では、Live でも Daily でも「You may not use any engines to analyze ongoing games」[確定] 8583921
- **E5** ボットとの対局を始める前に、見せるかを利用者が選ぶ（E1）。既定値は書かれていない [判定不能]
- **E6** 時間のグラフは [判定不能]。手ごとの時間を棋譜の欄に並べる表示はあるが、対局の最中に見えるかは書かれていない [確定] 8646920
- **E7** 終局後のポップアップに「Game Review」のボタンがあり、手ごとに Brilliant から Blunder までの分類と精度の数字を出す [確定] 8584089。PGN に `[%eval]` が入るか、開き直してグラフに戻るかは [判定不能]

## Arena

公式の頁 `http://www.playwitharena.de/`、同梱の `Readme/readme.txt`（Windows 3.5.1）と Linux 版の `Readme/Readme.txt`（3.10beta）、トップの `pic/Screenshot4.jpg` だけ。
説明書は CHM 形式で、この調査の環境では開けなかった。

- **E1** 解析の行に深さ・時間・kNodes・kN/s・評価値・読み筋を出す。行はエンジンごとに1枠で、スクリーンショットでは3つ並ぶ [確定] readme 3.5「kNodes in mainlines」、スクリーンショット
- **E2** 盤の下にエンジンごとの解析の行。盤の上にエンジンごとの色の矢印（readme 3.0「arrow colour」）。棋譜の欄の下に小さな折れ線の枠 [確定]（スクリーンショット。解析の最中のもの）。その枠がヘルプの目次の「move info and statistics window」かは [推定]（確信度 60）
- **E3** 枠の縦軸は −3〜+3 の目盛りで、横軸は手数 [確定]（スクリーンショット）。符号の向き、エンジン別の線か、対局の最中に描くかは [判定不能]（CHM の文字列を `graph` `curve` `statist` で検索し、出たのは頁名と画像名だけ）
- **E4・E5・E6** [判定不能]（同じ理由）
- **E7** 3.9beta（Linux）で PGN の `[%clk` `[%eval` `[%emt` を読めるようになった。棋譜の欄に、評価値・コメント・読み筋・定跡名を出し分けるボタン4つ [確定] Linux 版 Readme.txt。グラフに戻るかは [判定不能]

## cutechess

版は `5e84232be454`。パスは `projects/gui/src/` から。

- **E1** 白と黒のエンジンそれぞれに表が2つ。統計（NPS・Hash・Pondermove・Ponderhit・TB）と読み筋（Depth・Time・Nodes・Score・PV）。エンジンが考え始めるたびに消す [確定] `evalwidget.cpp`
- **E2** 右の dock に「White's evaluation」「Black's evaluation」、下の dock に「Evaluation history」。どれも表示メニューで出し入れできる [確定] `mainwindow.cpp` の `createDockWindows`
- **E3** 対局の最中に1手ごとに描く（`scoreChanged` → `EvalHistory::onScore`）[確定] `evalhistory.cpp`
  - 白のエンジンと黒のエンジンを別の線（手数の偶奇で graph 0 と 1）で描き、下を塗る [確定]
  - 縦軸は評価値（ポーン）で ±15 で切る（`qBound`）[確定]
  - 黒の手の値は符号を返す。白から見る向きにそろえている [推定]（`addData` の符号の反転と、エンジンが自分の側から値を返すという前提から。確信度 70）
- **E4** 表は対局者に結び付く（`setPlayer`）。人の手番の欄には値が来ない [推定]。人とエンジンの対局で表示を変える分岐は見つからない（`mainwindow.cpp` を `isHuman` で検索）[確定]
- **E5** 隠す設定は無い（`settingsdlg.ui` の文字列の全件に無い。「Show move arrows」は直前の手の矢印）[確定]
- **E6** 時間のグラフは無い（ファイル一覧を `chart` `graph` `plot` で検索）[確定]。手ごとの時間は PGN のコメントに入る
- **E7** 指し手ごとに `{+0.35/16 5.1s}` の形のコメントを書く（`chessgame.cpp` の `evalString`）。棋譜の欄にそれを緑で出し、C キーで出し入れする（`movelist.cpp`）。コメントから評価値を読む `PgnGame::extractScores`（`projects/lib/src/pgngame.cpp`）はあるが、呼ぶのは `EvalHistory::setPgnGame` だけで、それを呼ぶのはタブの対局の本体が消えたとき（`mainwindow.cpp`）に限る。GUI に PGN を開く口は無く（`mainwindow.cpp` のファイルの口は保存だけ）、`gamedatabasedlg.cpp` も `EvalHistory` を使わない。保存した PGN を開いてグラフを作り直す経路は無い [反証]（1回目の調べは「作り直す」と書き、別の目が開き直して否定した。確信度 80）

## En Croissant

版は `8f9e5c0efce4`（0.16.1。`research/other-guis/en-croissant.md` は 0.15.1）。

- **E1** 対局の画面（`src/components/boards/BoardGame.tsx`）にあるのは、対局の情報と、投了・中止・Analyze・Engine Logs のボタン、棋譜の欄だけ。Engine Logs と Analyze は対局中も押せる。エンジンの解析を動かす `EvalListener` は解析の画面（`BoardAnalysis.tsx`）にしか置かれていない [確定]。相手のエンジンとのやり取りの生のログは、対局中も Engine Logs（`EngineLogsView`）で見られる [確定]
- **E2** 評価値のバーの部品は盤（`Board.tsx` の `EvalBar`）に付いたまま。ただし対局の指し手は手と時計しか持たない（`BoardGame.tsx` の `appendMove` と `src-tauri/src/game.rs` の `GameMove`）ので、値は空のまま [確定]
- **E3** 対局の画面ではグラフを描かない [確定]。解析の画面の `EvalChart` は、縦軸が 2/(1+e^(−0.004cp))−1 で範囲は ±1、正は白の優勢。WDL の表示に切り替えられる [確定] `src/components/common/EvalChart.tsx`
- **E4** エンジン同士なら中止ボタンと、白と黒のログの切り替えが出る。それ以外は同じ [確定] `BoardGame.tsx`
- **E5** 評価値として見せる欄は無い。ただし対局中も Engine Logs で相手のエンジンの生のログを見られ、Analyze で解析の画面へ移れる。隠す設定は無い [確定]（E1・E2 から）
- **E6** 時間のグラフは無い（`ReportPanel.tsx` を `clock` `time` で検索）[確定]。時計の値は指し手ごとに残る
- **E7** 対局後に「Analyze」で解析の画面に移る [確定]。PGN の書き出しは `[%eval]` と `[%clk]` を書き、読み込みは `[%eval]` を評価値に戻すのでグラフに出る [確定] `src/utils/chess.ts` の 99〜110 行と 398〜420 行。対局中の評価値はそもそも残らない [確定]（E2 から）

## Nibbler

版は `772a0235fc31`（package.json は 2.5.9）。パスは `files/src/` から。

- **E1** 対局の機能がある。Play メニューの「Play this colour」（F9）と「Start self-play」（F11）[確定] `main.js`。対局の最中も、解析のときと同じ欄（候補手・評価値・読み筋・深さなど）と盤の上の矢印を出す。描画の関数（`draw_infobox`・`draw_canvas_arrows`）は対局中かどうかで分かれない [確定] `renderer/95_hub.js`、`renderer/81_arrows.js`、`renderer/82_infobox.js`
- **E2** 欄・矢印・グラフ。状態の欄には人の手番に「YOUR MOVE」と出る [確定] `renderer/83_statusbox.js`
- **E3** 対局の最中も描く [推定]（描画に対局中を除く分岐が無いことから。確信度 75）。グラフの作り [確定] `renderer/55_winrate_graph.js`、`renderer/50_table.js` の `get_graph_y`:
  - 縦軸は 1/(1+0.5^(cp/100)) の勝ちの見込みで、白から見る（黒番の値は符号を返す）
  - 1/3 と 2/3 に横線。端は画面の中に収める
  - 線は1本。エンジンが1つなので両者の区別は無い
- **E4** 対局中は探索の上限を対局用の値（`search_nodes_special`）に切り替える。前の局面から推した値を作る処理は止める（`maybe_infer_info`）[確定]
- **E5** 隠す設定は無い（`config_io.js` の鍵の一覧に無い）[確定]。勝率の向きは現在の手番（既定）・白・黒から選べる（「Winrate POV」）[確定]
- **E6** 時間のグラフも時計も無い（`renderer/10_globals.js` を `clock` `time` で検索）[確定]
- **E7** PGN は評価値を書かず、読むときもコメントを捨てる [確定] `renderer/60_pgn_utils.js` の `make_pgn_string`、`renderer/61_pgn_parse.js`
