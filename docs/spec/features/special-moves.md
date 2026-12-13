# 機能要件: 特殊な手の挿入

追跡: #115（親は #289）
main にあるか: **読める。書けない**

## いまどうなっているか

### 読める

`JKFSpecial`（`src/entities/kifu/model/jkf.ts`）は**8つ**を持つ。

| 定数         | 意味                 |
| ------------ | -------------------- |
| `TORYO`      | 投了                 |
| `JISHOGI`    | 持将棋               |
| `SENNICHITE` | 千日手               |
| `TSUMI`      | 詰み                 |
| `FUZUMI`     | 不詰                 |
| `TIME_UP`    | 時間切れ             |
| `CHUDAN`     | 中断                 |
| `KACHI`      | 入玉勝ち（宣言勝ち） |

これらは棋譜ストリームの行に**指し手と同じ欄で**出る
（`readableMove` が `move` と `special` の両方を扱う）。
分岐の候補一覧にも同じ集合で入る。

Rust 側の索引は、特殊な手を局面を動かさない節として入れる（直前の手と同じ局面）。
画面が JKF に書き出さない特殊な手（封じ手・不戦勝など、JKF の語の無いもの）では、画面と同じく
その線を切り、その手で始まる変化は数えない（`index_builder.rs` の `walk_line`）。

### 書けない

**挿入する経路が1つも無い。** 盤で指せるのは合法手だけで、
棋譜ストリームのメニューにあるのは「削除」「入れ替え」だけ。

## 受入条件（#115）

- 中断／投了／引き分け／持将棋／千日手／詰み／不詰
- 時間切れ／反則勝ち／反則負け／入玉勝ち 等
- 棋譜末端への特殊手の挿入と、**各形式（KIF / CSA / JKF）への出力整合**

**受入条件の一覧は `JKFSpecial` の8つより広い。**
反則勝ち・反則負けは `JKFSpecial` に無いので、
どう表すか（`OTHER` 的な逃がしを作るか、定数を増やすか）は決まっていない。

## 触ることになる画面

| 画面                                        | 何が変わるか                           |
| ------------------------------------------- | -------------------------------------- |
| [棋譜ストリーム](../screens/kifu-stream.md) | 末尾に特殊手を足すメニューが増える     |
| [盤](../screens/board.md)                   | 「投了」を押す場所が要る（対局と共通） |

## 出力の整合が本体

**この issue の重さは UI ではなく変換にある。**

同じ `special` が KIF / KI2 / CSA / JKF で別の綴りになり、
形式によっては表せないものがある。`normalize_jkf` と `convert_jkf_to_format`
（Tauri コマンド）を通る往復で落ちないことを確認する必要がある。

**いま見ているのは、対局の終局で書く7種（投了・切れ負け・詰み・千日手・持将棋・入玉勝ち・中断）だけ。**
保存の経路（`write_kifu_file_internal`）で kif・csa・jkf へ書いて読み戻す
（`src-tauri/src/kifu/convert.rs` の `every_special_move_a_game_ends_with_survives_a_round_trip`）。
不詰と、KI2・`convert_jkf_to_format` の経路は見ていない。`docs/OPEN-QUESTIONS.md` Q-004 が
「棋譜変換の golden round-trip テストは2〜3時間の作業」として置いてある問い。
**特殊手を書けるようにする前に、この往復のオラクルを先に作るべき。**

Rust 側の `kifu_reader.rs` には
「クレートが `special` にしない終局理由（`%TIME_UP` など）もここで止まる」という
注記がある。**読み取りの側でも全部が `special` になるわけではない。**

## 対局との関係

対局が入ると、終局の理由（`GameOverReason`）を棋譜の `special` に落とす経路が要る。

| `GameOverReason` | 対応する `special`                          |
| ---------------- | ------------------------------------------- |
| `Resign`         | `TORYO`                                     |
| `DeclareWin`     | `KACHI`                                     |
| `Timeout`        | `TIME_UP`                                   |
| `Rule`           | `TSUMI` / `SENNICHITE` / `JISHOGI` のどれか |
| `Aborted`        | `CHUDAN`                                    |
| `RulingTimeout`  | `CHUDAN`                                    |
| `EngineFailure`  | **対応が無い**                              |

**`Aborted` と `RulingTimeout` が同じ綴りなのは意図**（理由は
`CONTEXT.md` の「対局」の中断とアプリの異常）。

最後の1行が決まっていない。→ [game-play.md](game-play.md)

**`Rule` の内訳も3つには収まらない。** `judgeGameOutcome`
（`src/entities/game/lib/gameOutcome.ts`）が返す6種の対応。

**先に `JISHOGI` の意味を決める必要がある。** 棋譜の綴りとしての「持将棋」は
**引き分けで終わった持将棋**を指す（勝ちで終わったものは `KACHI`）。
その読みで埋めると下の表になる。

| 終局             | 勝敗       | `JKFSpecial`                         |
| ---------------- | ---------- | ------------------------------------ |
| 詰み             | 勝敗が付く | `TSUMI`                              |
| 千日手           | 引き分け   | `SENNICHITE`                         |
| トライルール     | 勝敗が付く | **無い**（`KACHI` は入玉宣言の綴り） |
| 手詰まり         | 勝敗が付く | **無い**                             |
| 連続王手の千日手 | 勝敗が付く | **無い**（反則負けの綴りが無い）     |
| 最大手数         | 引き分け   | `JISHOGI`（下の注）                  |

**最大手数は `JISHOGI` で書く**（2026-12-09、[game-play.md](game-play.md) の判断 P10）。ShogiHome は最大手数の終局を `IMPASS`（KIF の「持将棋」）で書き、ShogiGUI も「指定手数で引き分け（持将棋）」と書く（`research/shogihome/09-game-start-and-record.md`、`research/other-guis/game-play.md`）。

下3つは受入条件の「引き分け」「反則勝ち／反則負け」と同じ穴で、
`JKFSpecial` を増やすか逃がしを作るかが決まっていない。
27点法・24点法の宣言による終局は
`judgeGameOutcome` ではなく `judgeDeclaration` から入る（[game-play.md](game-play.md)）。

## 判断の軸

`docs/PREMISES.md` P-008 と `docs/OPEN-QUESTIONS.md` Q-003。
着手順は #289 が「#113 → #114 → #115」と決めている。
