# 状態遷移表: game-session（L1）

対象: `src-tauri/src/engine/game/session.rs`（状態機械）、`stall.rs`（手番が止まったことの監視）、
`start.rs`（起動の段取りと締切）、`input.rs`（入口の書式）、`search.rs`（1回の `go`）、
`clock.rs`（持ち時間）、`manager.rs`（`GameManager`）、`events.rs`（出来事の宛先）、
`src-tauri/src/engine/commands/game.rs`（Tauri コマンド）。
エンジンの出力を読む側は `src-tauri/src/engine/protocol.rs`。

上位は [app.md](app.md)。エンジンプロセスの生死は [engine.md](engine.md)、
棋譜側のカーソルと分岐計画は [game.md](game.md) が持つ。
**[game.md](game.md) とは別物。** あちらは「棋譜を読む・辿る・編集する」で、
こちらは「対局が進む」。同じ `game` で始まるが状態機械は交わらない。

## 責任の切れ目

**Rust はここで将棋のルールを持たない。**

合法手と成りの判定は**既にフロントにある**
（`src/shared/lib/shogi/legalMoves.ts`。判定は oxshogi の `listLegalMoves`）。盤の表示
（移動可能マスの強調・成り選択）と、対局の手を記録へ積むとき（`fromUsiMove`）が同じものを読む。
Rust に重ねると合法手判定が2実装になる。ルールをフロント側に寄せるのはそのため。

詰み・手詰まり・千日手・連続王手の千日手・トライルール・最大手数の判定も
**フロントにある**（`src/entities/game/lib/gameOutcome.ts` の `judgeGameOutcome`）。
判定は全部 oxshogi の `RecordCursor.judgeGameOutcome` が行い、`gameOutcome.ts` は
設定と結果を写すだけ。盤の表示も裁定も oxshogi なので、合法かの答えは割れない。

**持将棋の27点法・24点法はそこに入らない。** 宣言の規則なので、条件を満たしただけでは
終局しない。点数を読んで宣言の可否を返すのは `judgeDeclaration`
（`lib/jishogiDeclaration.ts`）の側で、利用者の宣言操作から呼ぶ。
**反則の判定はどちらにも無い**（→ #536）。

Rust はどれも持たない。その帰結として、**Rust は手が決まっても次の `go` を
自分では出せない**——指した後の局面が終局かどうかを知る手立てが無いため。
`AwaitingRuling` で止まり、フロントの裁定（`continue_game` / `end_by_rule`）を待つ。

**裁定を返すのは `GameSessionProvider`**（`src/entities/game-session/model/provider.tsx`）。
判定を組むのは `GameSessionRulingGate` で、`judgeGameOutcome` を注入で受けている。
画面の側は `docs/spec/features/game-play.md`（**対局の画面はいま1枚も無い**）。

**指し手列の権威はフロント。** Rust の `Runner.moves` は `go` を組むための写しで、
`continue_game` が毎手上書きする。書き込むのは `start`（`initial_moves`）と
`accept_continue` の2箇所だけ（不変条件6）。

## 状態（Rust セッション）

`session.rs` の `Phase`。

**記号は他の表とも重なる。** `G0`〜`G2` は [game.md](game.md) の3つと完全に、
`A0`〜`A4` は [app.md](app.md)（上位の表）の5つと完全に重なる。**どちらも別物。**
**記号だけで書かず、どの表かを添えること**（`failure-surfacing.md`）。

| 記号   | 状態                                                    | 判定                                       |
| ------ | ------------------------------------------------------- | ------------------------------------------ |
| **G0** | `side` の着手待ち。**時計は動くとは限らない**（下の 3） | `Phase::Thinking { side }`                 |
| **G1** | 手が決まり、裁定待ち。**時計は止まる**                  | `Phase::AwaitingRuling { last_mover, .. }` |
| **G2** | 終局                                                    | `Phase::Over { result }`                   |

`G1` の `since` から `RULING_TIMEOUT` で対局を終える（`RulingTimeout`。**利用者の中断とは別の値**）。
時計が止まっているので、この打ち切りが対局者の持ち時間を削ることはない。

## 外部の状態（エンジンプロセス）

外部プロセスの状態を列に入れる理由は [engine.md](engine.md)。
`Player.activity` を先後それぞれが持つ。

| 記号   | 状態                                     | 判定                                                         |
| ------ | ---------------------------------------- | ------------------------------------------------------------ |
| **A0** | 何もしていない                           | `Activity::Idle`                                             |
| **A1** | 本番の思考中                             | `Activity::Searching { kind: SearchKind::Search, .. }`       |
| **A2** | 先読み中                                 | `Activity::Searching { kind: SearchKind::Ponder { m }, .. }` |
| **A3** | 止めた。**この結果は採らない**           | `Activity::Stopping { req, restart }`                        |
| **A4** | 止めたのに応答しない。**探索中とみなす** | `Activity::Unresponsive`                                     |

**「走っている探索をどう扱うか」はこの enum が全部持つ。**
別のフラグと併せ持たないこと。持つと「立てる場所」と「読む場所」が割れ、
どちらか一方しか見ない分岐ができる。

人間側の `activity` は常に `A0`（`engine` が `None` なので `spawn_search` を通らない）。

## イベント

| 記号    | イベント                       | 発生源                                                                                         |
| ------- | ------------------------------ | ---------------------------------------------------------------------------------------------- |
| **E1**  | `submit_move(side, mv)`        | 人間の着手（フロントが合法性を検査してから呼ぶ）                                               |
| **E2**  | `continue_game(moves)`         | 裁定「続く」                                                                                   |
| **E3**  | `end_by_rule(winner, detail)`  | 裁定「終局」（詰み・千日手・持将棋・最大手数・反則）                                           |
| **E4**  | `resign(side)`                 | 人間の投了                                                                                     |
| **E5**  | `abort()`                      | 利用者の中断                                                                                   |
| **E6**  | `close()`                      | 対局を閉じてエンジンを待機させる（止め終わりを確認できなければ落とす）                         |
| **E7**  | `bestmove <手>`                | `SearchOutcome::Move`                                                                          |
| **E8**  | `bestmove resign`              | `SearchOutcome::Resign`                                                                        |
| **E9**  | `bestmove win`（入玉宣言）     | `SearchOutcome::DeclareWin`                                                                    |
| **E10** | エンジンの出力が終わった       | `SearchOutcome::Failed`。発生源は `protocol.rs` の EOF 検出※9                                  |
| **E11** | 打ち切りに応じた `bestmove`    | `SearchOutcome::StoppedCleanly`（`GameOverReason::Aborted` とは別物）                          |
| **E12** | **`stop` に応じない**          | `SearchOutcome::StopTimedOut`。`SEARCH_STOP_GRACE`超過か、書き込みが `WRITE_TIMEOUT`で返らない |
| **E13** | `info`                         | `SearchMessage::Info`                                                                          |
| **E14** | tick: 手番側の時計が尽きた     | `on_tick` の `has_expired`                                                                     |
| **E15** | tick: 裁定が返らない           | `on_tick` の `RULING_TIMEOUT`                                                                  |
| **E17** | tick: 止め終わりの待ちが長すぎる       | `on_tick` の `SETTLE_TIMEOUT`                                                                  |
| **E18** | 思考が長すぎる                 | `on_tick` の `stalled_turn`。**3つの締切のどれか**（※12）                                      |
| **E16** | 世代の合わない `SearchOutcome` | `req` が `activity` のものと違う                                                               |

**E7〜E12 は「そのとき `activity` が何だったか」で意味が変わる。**
`A1` / `A2` なら採る候補、`A3` なら捨てる、それ以外なら世代違い（E16）。

## 表

`—` はそのイベントがその状態で起きないか、状態が変わらないもの。
`Err` は呼び出し側に文字列を返して状態を変えないこと。

テスト列の意味: `✓` そのセルを固定するテストがある / `△` 一部の列だけ /
`✗` 未検証（実装上は経路があるが、踏むテストが無い）。

| イベント                              | G0 思考中                                                                  | G1 裁定待ち                                                                   | G2 終局                      | テスト |
| ------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------- | ------ |
| **E1** 人間の着手                     | 手番かつ人間なら → G1※1。手番でない／エンジン側／形が壊れた手は `Err`      | `Err`（`PENDING_RULING`。一時的）                                             | `Err`（`ALREADY_OVER`）      | △※10   |
| **E2** 裁定「続く」                   | `Err` "not awaiting a ruling"                                              | 検算を通れば → G0※2。上限を超えたら → G2（`Rule`）で `Ok`※3。落ちたら `Err`※3 | `Err`（`ALREADY_OVER`）      | △※10   |
| **E3** 裁定「終局」                   | → G2（`reason: Rule`）                                                     | → G2                                                                          | `Err` "game is already over" | △※10   |
| **E4** 人間の投了                     | → G2（`winner` は相手）。エンジン側を指定したら `Err`                      | → G2                                                                          | `Err`（`ALREADY_OVER`）      | △※10   |
| **E5** 中断                           | → G2（`reason: Aborted`、`winner: None`）                                  | → G2                                                                          | `Err` "game is already over" | △※10   |
| **E6** 閉じる                         | E5 を通し、**探索が止め終わるのを待ってから**エンジンを落とす※4              | 同左                                                                          | 同左                         | ✗      |
| **E7** `A1` からの `bestmove`         | 形が通れば → G1※1。通らなければ → G2（`EngineFailure`）                    | 起きない※5                                                                    | `gameover` を送って `A0`※6   | △※10   |
| **E7'** `A2` / `A3` からの `bestmove` | **採らない。** `A0` に落とし、`A3` で `restart` なら `go` を出し直す※7     | 採らない                                                                      | 同左※6                       | △※10   |
| **E8** `bestmove resign`              | `A1` からなら → G2。`A2` / `A3` からは採らない                             | 採らない                                                                      | 同左※6                       | ✓※10   |
| **E9** `bestmove win`                 | `A1` からなら → G2（`winner` は自分）。他は採らない                        | 採らない                                                                      | 同左※6                       | ✗      |
| **E10** 出力が終わった                | → G2（`EngineFailure`、`winner` は相手）。**採る採らないに関わらず**       | 同左                                                                          | 同左※6                       | ✗      |
| **E11** 打ち切りの `bestmove`         | `A3` の `restart` が立っていて手番側なら `go` を出し直す※7。他は何もしない | 何もしない                                                                    | 同左※6                       | ✗      |
| **E12** `stop` に応じない             | → G2（`EngineFailure`）。**その側は `A4` になり `gameover` を送らない**※6  | 同左                                                                          | 同左                         | △※10   |
| **E13** `info`                        | 手番側のものだけ流す※8                                                     | 流さない※8                                                                    | 流さない                     | △※10   |
| **E14** 時計が尽きた                  | 成立するなら → G2（`Timeout`）※11                                          | 起きない（時計が止まっている）                                                | —                            | ✓※10   |
| **E15** 裁定が返らない                | —                                                                          | → G2（`RulingTimeout`、`detail` 付き）                                        | —                            | ✓      |
| **E17** 止め終わりの待ちが長すぎる            | → G2（`EngineFailure`）                                                    | 起きない（止め終わりの待ちは `G0` だけ）                                              | —                            | ✓      |
| **E18** 思考が長すぎる                | ※12 の締切に当たれば → G2（`EngineFailure`）                               | 起きない                                                                      | —                            | △      |
| **E16** 世代違い                      | 捨てる                                                                     | 捨てる                                                                        | 捨てる                       | △※13   |

### 注

※1 `decide_move`。**時計を締めてから** `G1` へ入る（`running_clock()` は
`G0` の間しか値を返さないので、順序が逆だと 0 になる）。締めた結果が時間切れで、かつ
その側の時間切れが成立するなら（※11）、裁定を待たずに直接 `G2`（`Timeout`）へ落とし、
`MoveDecided` も出さない。**その手は指されなかったものとして扱う。**

※2 `accept_continue`。渡された `moves` で `Runner.moves` を上書きし、`G0` へ。
その中で `hand_turn_to` が相手側の `activity` を見て `Handover` の4値に振り分ける。

| `activity`              | 判定            | すること                                                                                                                                                                                                        |
| ----------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `A2` で先読みの手が一致 | `PonderHit`     | `ponderhit` を送り `A2` → `A1`。**エンジンはそのまま考え続け、時計はここから動く**（先読みの時間は無料）。**送信に失敗したら `StopThenStart` へ倒す**（送れていないのに「考えている」ことにすると時計だけ進む） |
| `A2` で一致しない       | `StopThenStart` | 打ち切って `A3 { restart: true }` へ                                                                                                                                                                            |
| `A1`                    | `StopThenStart` | **手番でない側が本番の思考をしている＝組み立てを間違えている。** `A0` と同じ扱いにすると探索中のエンジンへ `go` を送ることになるので、止めてから始め直す。`warn` を出す                                         |
| `A3`                    | `StopThenStart` | 既に止めてある。`restart` を立てるだけ                                                                                                                                                                          |
| `A4`                    | `Unusable`      | 止めたのに応答しないエンジンには渡せない。→ G2（`EngineFailure`）                                                                                                                                               |
| `A0`                    | `StartNow`      | その場で `go`                                                                                                                                                                                                   |

指した側は、裁定が通ってから先読みへ入る（`start_ponder`）。
**裁定の前に始めないのは、指せない手の上で読ませないため。**

※3 `accept_continue` が **`Err` で断る**検算は4つ。
**`moves` が「いまの写し＋決まった手」ちょうど1通りであること**（長さと接頭辞）、
末尾が直前に決まった手であること、`moves.len()` の偶奇が次の手番と合うこと、
**決まった1手**の形が通ること。

**手数の上限（`MAX_PLIES`）だけは断らない。** 4つを通ったうえで超えていたら、
`Ok` を返して `G2`（`Rule`）へ落とす。断ると、フロントが返せる列は一意に固定されて
いるのでやり直しても同じ `Err` になり、E15 で「アプリが裁定を返さなかった」として
対局が終わる——返しているのに。**検算の後に置く**のは、食い違った長い列が接頭辞を
1手も見られないまま「上限に当たった」として終局しないため。

**権威はフロントだが、受け取ったものが直前の手の続きであることは検査する。**
末尾と偶奇だけでは足りない——途中局面から始めた対局で「対局開始以降の手だけ」を
渡すと全部通り、写しが黙って短くなり、次の `go` は棋譜の開始局面に途中の手を継ぎ足した
**別局面**を送る。エンジンはそこの合法手を返し、フロントは現局面で非合法と裁定する。

**写しの側（`self.moves`）の形は見ない。** 書き込む口は `start` と
`accept_continue` の2つ（不変条件6）で、どちらも入るものを検証しているから。
3つ目を増やすなら、そこでも形を見ること。
4つのどれかで落ちると `G1` のまま留まるので、フロントが直さなければ E15（`RULING_TIMEOUT`）で対局が終わる。

※4 `GameSession::close` は「止める（`CLOSE_ABORT_TIMEOUT`） →
**止め終わるのを待つ**（`CLOSE_IDLE_TIMEOUT`） → 待機させる」の順。止め終わりを確認できなければ待機させずに落とす。
待機させたプロセスは同じ起こし方の次の対局が借りる（[engine-pool.md](engine-pool.md)）。

**その間、対局は `GameManager` から外れている。** `GameManager::close` は `sessions` から
外してから待つので、その間 `sessions` を引いても見つからない。
`closing` がその間を埋めていて、`get_game_state` / `submit_game_move` は
「知らない対局」ではなく「いま閉じている」で断り、`list_games` はその ID を含める。
埋めないと、**生きている対局への再同期が「無い対局」として断られる**。
**上限は別々に持つ。** 1つの予算を分け合うと、止めるのに使ったぶんだけ止め終わりの待ちが縮む。
**この表は秒数を書かない**（定数を動かすと嘘になる）。値は定数名で指し、
大小関係は `the_watchdogs_are_ordered` が式で固定する。止め終わりの待ちが止め終わりの最悪値より
長いことは `the_watchdogs_are_ordered` が固定する。
待たずに落とすと、`stop` を送ろうとしている探索の足元で
プロセスが消え、**正常に閉じただけで毎回「エンジンが応答しない」のログが出る**。
`A4` は待っても返らないと分かっているので、止め終わったものとして数える。

上限を置くのは、書き込みが詰まると `close_game` が無期限に返らないため。
**超えたら、止め終わっていなくても落とす**（警告を1行残す）。落とす側にも上限があり
（`engine/child.rs` の `KILL_TIMEOUT`）、そちらを超えるとプロセスが残る。

エンジンへの書き込みは**1本の列**を通る（`protocol.rs` の `run_writer`）。
投入順がそのままワイヤ上の順になり、上限（`WRITE_TIMEOUT`）もそこ1箇所。
`readyok` の前の `position` / `go` / `usinewgame` は積まずに断る（状態機械 `oxshogi_usi::UsiMachine`）ので、
列の外で待つコマンドは無い。`readyok` そのものを待つ上限は `READY_TIMEOUT`。

**これらの上限が効くのは、書き込みが非同期だから**（`ChildWriter::write_line`）。
同期の write を async のタスクの中で直に呼ぶと `poll` が返らず、
`timeout` は発火する機会そのものを持たない。

なお `GameManager::close` は `Arc::try_unwrap` が通らないと、中断だけ通して
セッションを**`GameManager` へ戻し** `Err` を返す。戻すのは、手掛かりを残さずに
エンジンだけが残るのを避けるため。次の `close_game` か `close_all` で落とせる。

アプリを閉じるときは `lib.rs` が `close_all` → `shutdown_all` を呼ぶ。
**`RunEvent` を2つとも受ける。** macOS の Dock の「終了」とログアウトは `NSApp terminate:` で
`ExitRequested` を出さず、届くのは `Exit` だけ（ウィンドウの × と ⌘Q は逆。⌘Q はメニューの項目がウィンドウを閉じる）。

上限は2つに分けてある（`CLOSE_TIMEOUT` / `SWEEP_TIMEOUT`）。
1つで包むと、対局を閉じるのに使い切ったときに掃除の future が1度も poll されず、
**解析用エンジンは掃除からしか届かない**ので必ず残る。

`CLOSE_TIMEOUT` を超えても掃除が拾う。残るのは `SWEEP_TIMEOUT` が尽きて `kill` が
届かなかった後続と、`KILL_TIMEOUT` を超えても OS が終わらせなかった回（→ `failure-surfacing.md` の F-25）。
`kill` は `quit` を書かずにシグナルを送り、待ち手のタスクが終了状態を見届ける
（`engine/child.rs`）ので、stdin を閉じて走り続けるエンジンも落ちる。
**`#!` のラッパーから起こした孫のエンジンまで落ちるのは、unix で、`kill` の時点で子が
まだ生きている回だけ**（そのときはプロセスグループへ送る）。子（ラッパー）が先に終わって
いた回（`KillOutcome::AlreadyExited`）はグループへ送らず、非 unix（`.bat` / `.cmd` の
ラッパー）は子しか落とさない。どちらも孫を止めるのは stdin の EOF だけ（→ F-25）。

※5 `G1` に入るのは手番側の探索が終わった直後なので、その側は既に `A0`。

※6 `gameover` を送る口は2つあり、**側の状態で分かれる**。

- **探索中だった側**（`A1`〜`A3`）: `finish` の時点では送らない。探索中のエンジンへ
  送るのはプロトコル違反なので、`bestmove` が返って `A0` になるまで待つ。
  送るのは `on_search_outcome` の `Phase::Over` の arm
- **`finish` の時点で `A0` だった側**: `finish` がその場で送る（`idle_sides`）。
  人対人や、両者が `A0` で終局した対局では**これが唯一の送信経路**。
  消すと、探索していないエンジンに `gameover` が永久に届かない
  （`on_search_outcome` は `bestmove` が返らない限り呼ばれない）

**`Over` の emit は `send_gameover` より先。** 後に回すと、終局からイベント到着まで
書き込み1件ぶん（`WRITE_TIMEOUT` ＋ 列の待ち）空き、その間フロントは減り続ける
時計を描く。**順序は未検証**——`send_gameover` の宛先が `UsiProtocol` の具象で、
観測する継ぎ目が無い（→ #377）。入れ替える変異でも落ちない。

**`A4` には送らない。** `stop` に応じないエンジンは探索中とみなしているので、
`finish` の `idle_sides` にも入らない。その代償として、そのエンジンは
`close_game` まで探索したまま残る。

※7 `A3` の結果は着手として採らない。止めた探索の答えは**別の局面に対するもの**で、
いまの局面では非合法になりうる。採ると `MoveDecided` に載り、フロントが反則として
終局させるので、**エンジンが身に覚えのない負けを負う**。
`restart` が立っていて手番側なら、`go` を出し直す前に**時計を引き直す**
（止め終わりを待っていた `SEARCH_STOP_GRACE` ぶんを、1手も読んでいないエンジンの消費にしないため。
その間はどちらの持ち時間にも入らない）。

※8 **手番でない側**の `info` を落とすのは `on_search_info` の `is_to_move` 1本だけ。
先読み中の側は手番ではないので、手番が変わった後に届いたものと同じ判定で落ちる。
**世代の照合は別にある**（`is_current_search`。→ ※13）——打ち切った探索が
取り消しと同時に吐いた `info` は、手番が合っていても別の局面のもの。

**`search.rs` では間引かない。** 探索タスクは起動時の値を握ったまま走るので、
`ponderhit` で本番へ昇格したことを観測できない。間引くと、先読みが当たった手番だけ
読み筋が1行も出なくなる（当たる率はエンジンが強いほど高い）。

**`is_to_move` の1行が守っているのは先読み中の側だけ。** 冗長と読んで消すと、
相手の手番中の先読みが画面に出る（世代は `info_from_a_stopped_search_is_not_shown`
が見る）。**間引きは1つも無い** → 埋まっていないセル。

※9 E10 の発生源は `protocol.rs` のアクター（`run_actor`）。読み取り（`start_reading`）が行をアクターへ送り、アクターが状態機械へ渡す。
読み取りの送り手（`Reading`）が落ちる時点でアクターへ出力の終わりを送り、アクターが状態機械に渡して（`on_output_end`）、状態機械が
探索を閉じて、待っている手順へ「もう来ない」を答える。**読み取りの終わり方は1つではない**
（stdout の EOF と、読み取り自体の失敗）。どの終わり方でも `Reading` は落ちるので、
そこ1箇所で全部を拾う（拾わないと、準備の手順が `READY_TIMEOUT` まで待つ）。

※10 **踏めているのは先後とも人間の1局と、`Runner` を直に組んだ単体のみ。**
`spawn_players` は人間側を飛ばすので、その設定なら**エンジンを1つも起動せずに
状態機械を通せる**。`Runner` はテストと同じモジュールにあるので、
`activity` を好きな状態にして `on_search_outcome` を直接呼べる。

**`△` の意味は表の冒頭にある**（一部の列だけ固定している）。ここで数え直さない。

`(G2, E7)`（終局後に届いた `bestmove`）は
`a_bestmove_after_the_game_ended_returns_the_engine_to_idle` が `Phase::Over` を置いて
踏んでいる。**ただし表明は `activity` が `A0` に戻ることだけ。** `gameover` が
実際に飛ぶことは見ていない——`send_gameover` の宛先が `UsiProtocol` の具象で、
観測する継ぎ目が無いため。`Phase::Over` の早期 return を `match` より後ろへ
動かしても、`activity` の代入はその手前にあるので落ちない。
**つまりセルは踏んでいるが、不変条件3 は依然として守られていない。**

`(G2, E7')` `(G2, E8)` `(G2, E12)` は踏めていない。

`(G0, E8)` は `ending_the_game_emits_over_with_the_clock_stopped` が踏む。
**ただし見ているのは `Over` が出たことだけ**で、※6 の順序
（`Over` の emit が `send_gameover` より先）は未検証——入れ替える変異でも落ちない（→ #377）。

出来事の宛先は trait なので観測できる（`game::events` の `RecordedEvents`）。
残っているのは**エンジンへ送ったコマンド**を観測する継ぎ目。

`(G2, E1)`（終局後の着手）は `a_finished_game_refuses_every_move_and_verdict_the_same_way` が
踏んでいる（着手・裁定・投了・中断の4つを同じループで見る）。
E1 / E4 の「エンジン側を人間として撃つ」分岐は
`a_seat_played_by_an_engine_refuses_human_moves_and_resignations` が踏んでいる。

※12 `Thinking` の監視は `stalled_turn` 1本。締切は3つあり、どれかに当たれば落とす。

1. `Settling` が `SETTLE_TIMEOUT` を超えた（止め終わりの待ちが長すぎる → E17）。
   **これだけは対局者の種別に関わらず見る**（止めた探索の話なので）
2. `Running` が持ち時間＋`HARD_TURN_LIMIT` を超えた。**喋っていても落とす**
3. `Running` が `SEARCH_GRACE` を超え、その間 `info` が1行も来ておらず、
   **かつそのエンジンがこの局で一度でも `info` を出したことがある**
   （`Player::has_spoken`）。
   **ここは持ち時間を見ない**——黙っているかどうかは持ち時間と無関係の信号で、
   足すと、持ち時間が長い対局で初手から固まったエンジンが持ち時間ぶん検出されない

**3 に `has_spoken` が要るのは、USI が `info` を義務にしていないから。**
1行も出さない実装（詰将棋ソルバを対局者に挿す、深さが変わったときだけ出すエンジン）を
沈黙で落とすと、正常に読んでいる `SEARCH_GRACE` 目に必ず負ける。
**引き換えに、一度も喋っていないエンジンを押さえるのは 2 だけになる**——
持ち時間が長い対局で初手から固まると、`持ち時間 + HARD_TURN_LIMIT` まで検出されない。
**2 は `has_spoken` を見ない。** そこが最後の歯止め。

**2 と 3 は手番側がエンジンのときだけ。** 人間は長考しても「応答しない」ではないし、
`info` を出さないので沈黙条件は常に満たされる。掛けると、30分切れ負けで11分考えた
人間が残り19分あるのに `EngineFailure` で負ける。人間の手番を締めるのは時計。

**2 は持ち時間に足す。** 絶対の値にすると、持ち時間の長い対局で時計より先に
発火する（60分の持ち時間で15分の長考が故障扱いになる）。

**2 と 3 は両方要る。** 3 だけだと、`info` を出しながら `bestmove` を返さない
エンジンに上限が1つも残らない（`enforce_engine_timeout` は既定で偽なので
時間切れも掛からず、探索タスクにも締切が無い）。3 から沈黙条件を外すと、
**一度でも喋ったエンジンは手番に入って `SEARCH_GRACE` 経った時点で必ず落ちる**
——正常に読んでいても、持ち時間が満額残っていても同じ（3 は持ち時間を見ない）。

**`last_progress` は2箇所で進む。** `begin_turn`（手番の開始）と
`on_search_info`（手番側からの `info`）。どちらも消せない。

**探索タスクの中には置かない。** あのタスクは起動時の値を握ったまま走るので、
`ponderhit` で先読みから本番へ昇格したことを観測できない。`on_tick` は
`TurnClock` を毎回読み直すので、昇格した手番も同じ監視が覆う。

`on_tick` から終局させると `Activity` は `Searching` のままなので、
`finish` の `idle_sides` に入らない＝**探索中のエンジンへ `gameover` を送らない**
（不変条件3）。打ち切りは `cancel` を通って探索タスクへ届き、
そちらが `stop` を出す。

どちらの分岐も `enforce_engine_timeout` を見ない。時間切れ負けではなく、
**黙ったエンジンを見つける**ためにある。

※11 `timeout_enforced`。**エンジンの時間切れは既定で成立しない**
（`GameSettings.enforce_engine_timeout` の既定が false）。この打ち切りが
当たるのはたいてい GUI 側の取りこぼしだから
（→ `research/shogihome/02-game.md` の `enableEngineTimeout` も既定 false）。
人間の時間切れは常に成立する。

※13 世代の照合は `Info` と `SearchOutcome` の両方に掛かるが、**踏めているのは `Info` 側だけ**
（`info_from_a_stopped_search_is_not_shown`）。`SearchOutcome` 側は「埋まっていないセル」を見ること。

## 1回の `go`（`search.rs`）

探索は手順「探索」（`UsiProtocol::search`）が返す `Search` で回す。受け手の登録は `protocol` の中だけにある。

| 相  | 何をしているか                                                                   |
| --- | -------------------------------------------------------------------------------- |
| 1   | `position` → `go` を書き、`bestmove` か打ち切りのどちらかを待つ。先読みが当たったら `PonderHit` のリクエストを受けて `ponderhit` を書く |
| 2   | 打ち切られたなら止め（`Search::stop`）、捨てる `bestmove` を `SEARCH_STOP_GRACE`まで待つ |

第2相で待つか・待った結果がどれかは `Search::stop` が決め、`StopAnswer` で返す。
対局はそれを終わり方へ写すだけ（`outcome_after_stop`）。潰すと、落ちたエンジンに「stop に応じなかった」という説明が付く。

| `StopAnswer`                 | 意味                                   | `SearchOutcome`  |
| ---------------------------- | -------------------------------------- | ---------------- |
| `Answered`                   | 打ち切りに応じた                       | `StoppedCleanly` |
| `Unanswered`                 | **まだ探索中**                         | `StopTimedOut`   |
| `Unreachable`（`Timeout`）   | **stdin を読んでいない**               | `StopTimedOut`   |
| `Unreachable`（その他）      | **送る先が無いか、プロセスが落ちた**   | `Failed`         |

`Unreachable`（`Timeout`）は、検討（`analyzer`）では失敗と読む。対局は `gameover` を書かずに対局を終える側へ倒す（`Activity::Unresponsive`）。

## 時計

**減っていく値ではなく、尽きる時刻を渡す**（`GameClocks::view`）。

減る値を渡すと、滑らかに見せたい側がそれを自分で減らすことになり、
「持ち時間を使い切ってから秒読みが減り始める」という規則が**境界の両側に生える**。
時刻なら受け手は `deadline - now` をクランプするだけで済み、その規則は Rust から出ない。

**Rust の中で何箇所にあるかは `GameClocks::view` の doc**（数を2箇所に
書くと、片方だけ直る経路ができる）。
1つだけ変えると、画面に秒読みが残っているのに時間切れになる。

**期限は過去を指しうる。** 尽きた持ち時間は「尽きた時刻」のまま送られ、
同じ手の間は `ClockUpdated` を何度出しても動かない。0 でクランプして「いま」を
指す形にすると、期限が emit ごとに前へ進む一方で受け手の「いま」は毎秒しか
動かないので、**表示が `0:00` と `0:01` を往復する**（秒読み中はずっと）。

```
ClocksView {
  black / white: { mainMs, byoyomiMs }        // 止まっている値
  running: { side, mainZeroAt, byoyomiZeroAt } | null
}
```

`running` が `null` になる理由は **`ClocksView::running` の doc** にある
（本文を2箇所に置くと、片方だけ直る経路ができる）。ここで押さえるのは1つ——
**`G1` と `G2` だけでなく `G0` でも `null` になりうる**こと。

**`G0` で `null` になるのは、渡す先に止める探索があったときだけ。** 先読みが外れた、
手番でない側が本番の思考をしていた、既に止めてある——`Handover::StopThenStart`
に落ちる場合。`StartNow` と `PonderHit` は emit より前に `begin_turn` を通るので、
`TurnChanged` は `running` を載せて飛ぶ。`ponder` の既定は偽なので、
**既定の設定では起きない。**

受け手は `running` の有無で分岐すること。**`null` を「対局が止まった」と
読まないこと。** 逆に「毎手 `null` が来る」と決め打つと、`running` を捨てて
次の `ClockUpdated`（最短 `CLOCK_EMIT_INTERVAL`）まで期限を持たないことになる。

時刻を出さないことで、受け手が減らす余地そのものを消している。

送っている時刻は壁時計で、**表示のためだけ**。時間切れの判定は単調時計
（`Instant`）で測るので、壁時計が飛んでも狂うのは表示だけで、次の更新で入れ直る。

消費時間は Rust が測って `MoveDecided.elapsed_ms` で渡し、フロントが棋譜に残す。
**測るのと残すので持ち主が違う。** 対局が終われば Rust 側の時計は消えるので、
永続的な持ち主は棋譜＝フロント。中断からの再開に必要な「残り時間の持ち込み口」は
まだ無い（`docs/spec/features/game-play.md` の「中断した対局を再開できない」）。

## この表が満たすべき不変条件

1. **`G0` の間、本番の `go`（`A1`）が出ているのは手番側のエンジンだけ。**
   相手側は `A0` / `A2` / `A3` / `A4`。破れると、手番でない側の `bestmove` を
   着手として採る。`hand_turn_to` は `A1` を見つけたら `warn` を出し、
   **`A0` と同じ扱いにせず止めてから始め直す**（※2）。
   `spawn_search` も `A0` でなければ `debug_assert` で止まる。

2. **1つの `go` に対して着手として採る `bestmove` は高々1つ。**

   守っているのは2つ。
   1. **`A3` の結果を採らない**（`on_search_outcome` の `accept`）
   2. **捨てる `bestmove` を受け取れなかったら、次の `go` を出さずに終局する**（E12）

   遅れて届いた `bestmove` が**次の探索**に流れることは無い。`stop` に `bestmove` を返さなかったエンジンは
   状態機械の止め待ち（`engine.md` の Q4）に残り、遅れた `bestmove` が来るまで次の探索を断る
   （`engine.md` の不変条件2）。

3. **`G2` に入ったら、全エンジンに `gameover` が届く。ただし `A4` を除く。**
   探索中だったエンジンには `bestmove` が返ってから送る（※6）。
   `A4` は探索中とみなしているので送らない。

4. **時計が動くのは `G0` かつ `turn_clock` が `Running` のときだけ。**
   守っているのは `running_clock()` 1本。`Phase::Thinking` と
   `TurnClock::Running` の両方が揃わなければ `None` を返す。
   呼ぶ側（`on_tick` / `clocks_view` / `decide_move` / `finish`）はこれを通すだけで、
   **独立した検査ではない。** ここの `Phase` 判定を「到達しない分岐」と読んで
   消すと、`snapshot` と `finish` が終局後も動いている時計を出す。

5. **`close_game` を呼ぶまでエンジンプロセスは落ちない。** 終局は落とさない
   （`gameover` の後に `usinewgame` で指し直せる形にしてあるため）。
   **アプリが動いている間は、呼び忘れるとプロセスが残る。** これはフロント側の契約。
   終了時は `lib.rs` の `close_all` → `shutdown_all` が拾う（※4）。

6. **`Runner.moves` を書くのは `start` と `accept_continue` の2箇所だけ。**
   権威はフロントにあり、Rust は写しを持つ。

7. **対局を捨てたら、走っているタスクも終わる。**
   `Runner` と `tick_loop` と探索の転送タスクは weak sender で持ち、
   `Runner` の `Drop` が走っている探索を cancel する
   （`CancellationToken` は drop では cancel しない）。

## 埋まっていないセル

**エンジンが絡むセルのうち、実プロセスを要するものは1つも固定できていない。**
`EngineRegistry::spawn` が `child::spawn` を直に呼んで実行ファイルを
起動する作りなので、**プロセスを差し替える口が無い**。

固定できているのは、人間だけで踏める経路（※10）と、`Runner` を直に組んで
`activity` を置いた単体、そして`GameManager` の出し入れ（`manager.rs`）。
`engine/commands/game.rs` は、Tauri コマンドの本体が `AppHandle` を要求するので
実機無しに呼べない。**純関数として切り出した部分**（断りの絞り）は
同ファイルの `mod tests` が踏んでいる。

とくに危ないもの:

| セル                                           | 状態                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `A4` になったエンジンの後始末                  | 探索したまま `close_game` まで残る。**`gameover` も届かない。** プロセスを落とすのは `close_game` と、終了時の `close_all` → `shutdown_all`                                                                                                                                                                                                     |
| `GameManager::close` の `Arc::try_unwrap` 失敗 | 中断だけ通して`GameManager` へ戻り `Err` が返る（※4）。終了時は `close_all` が拾う。**押し直す口は画面に無い** —— 対局の画面を外してあるので（`docs/spec/features/game-play.md`）、断られた対局は`GameManager` に残ったままになる                                                                                                                                   |
| `(G0, E13)` `info` の間引き                    | Rust は対局も解析も1行ごとに `emit` する。間引きは**受け手側**にあり、解析は `src/entities/analysis/model/waits.ts` が持つ（`resultFlushMs`）。対局の受け手は `GameSessionProvider` に在り、`searchInfo` の最善の候補を側ごとに持つが画面へは流さない（`publish` しない）ので、間引きの置き場はまだ無い。**`run_loop` は単一キューなので、`emit` が詰まると `bestmove` の処理がその後ろに並ぶ** |
| `(G0, E10)` 出力が終わった                     | 実プロセスを落とす手段がテストに無い                                                                                                                                                                                                                                                                                                            |
| `ponderhit` の**送信失敗**                     | ※2 の振り分けはどの行も `Runner` を直に組んで踏んである。**実機が要るのは `ponderhit` の書き込みが落ちたとき**（`stop_then_start` へ倒す分岐）                                                                                                                                                                                                    |
| `(G0, E9)` `bestmove win`                      | 入玉宣言。踏むテストが無い                                                                                                                                                                                                                                                                                                                      |
| `enforce_engine_timeout` が true のとき        | ※11 の分岐。既定 false 側しか通していない                                                                                                                                                                                                                                                                                                       |
| `E16` 世代違いの `SearchOutcome`               | `req` の照合。`Info` 側は `info_from_a_stopped_search_is_not_shown` が踏んでいる。`SearchOutcome` 側は `Runner` を直に組んで `req` をずらせば踏める（実機は要らない）。未検証                                                                                                                                                                   |
| 終了フックがエンジンを落とすこと               | `ExitRequested` / `Exit` のどちらでも走る形にしたが、**実機で確認していない**（Dock の「終了」とウィンドウの × で経路が違う）                                                                                                                                                                                                                            |
| `GameOverReason` が潰している区別              | `engineFailure` に落ちる経路は5本あるのに理由は1値（裁定タイムアウトと利用者の中断は `rulingTimeout` / `aborted` に分かれた）                                                                                                                                                                                                                   |

## 実装との対応

- 状態機械: `src-tauri/src/engine/game/session.rs`
- 手番が止まったことの監視: `src-tauri/src/engine/game/stall.rs`
- 起動の段取りと締切: `src-tauri/src/engine/game/start.rs`
- 入口の書式: `src-tauri/src/engine/game/input.rs`
- 1回の `go`: `src-tauri/src/engine/game/search.rs`
- 持ち時間: `src-tauri/src/engine/game/clock.rs`
- 走っている対局を持つ `GameManager`: `src-tauri/src/engine/game/manager.rs`
- 出来事の宛先（`GameEventSink`）: `src-tauri/src/engine/game/events.rs`
- Tauri コマンド: `src-tauri/src/engine/commands/game.rs`
- 境界に出る型: `src-tauri/src/engine/game/types.rs`
- エンジンの出力を読む側: `src-tauri/src/engine/protocol.rs`
- エンジンプロセスのレジストリ: `src-tauri/src/engine/registry.rs` → [engine.md](engine.md)
- フロント側の口: `src/entities/game-session/`
