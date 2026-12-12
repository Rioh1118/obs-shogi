# 状態遷移表: engine-pool（L2）

対象: `src-tauri/src/engine/pool.rs`（`EnginePool`）。借り手は `mate_search.rs`（詰み探索）、`game/start.rs`（対局。
待機させるのは `game/session.rs` の `close`）、`analyzer.rs`（検討。待機させるのは `release`、借りるのは `borrow`）。

上位は [engine.md](engine.md)（1本のプロセスの USI の状態 Q0〜Q5）と [mate-search.md](mate-search.md)。

## 何のためにあるか

起こしてから使えるまで 3.6〜3.9 秒かかる（評価関数 0.5 秒、定跡 2.9 秒）。生きているプロセスへ値を送り直して
`isready` を通すのは 0.11〜0.30 秒で、評価関数も定跡も読み直さない（`research/engines/usi-measurements.md` の「2回目の `isready`」）。使っていないプロセスを落とさずに待機させ、同じ起こし方の借り手へ貸す。

**起こし方は持たない。** 締切と取り消しが借り手ごとに違う（詰み探索は `analysis_start::start`、対局は
`game/start.rs` の `prepare_engine`、検討は `analyzer.rs` の `start_engine`）。

## 貸してよいか

次を全部満たすプロセスだけを貸す。新しく待機させたものから見る。

1. 借り手の役割が、最後に借りた役割と同じ（`Role`）
2. 起こし方（`Origin`）が同じ: 実行ファイル、作業フォルダ、評価関数と定跡のパス・大きさ・更新時刻
3. 送る値のうち重い名前（`binding::is_heavy`）の値が、送ってある値と同じ。重い名前は、評価関数と定跡を受ける名前、
   型が `string` か `filename` の名前、申告に既定値の無い名前
4. 待機している（探索しておらず、閉じていない）

ファイルの大きさと更新時刻まで見るのは、同じ値を送り直してもエンジンが読み直さないから。同じパスのまま置き換えた
ファイルは、使い回すと古い中身のまま指す。

## 合わせ直す（`refit`）

借りたプロセスは、次のどれかに当たれば合わせ直す。当たらなければ何も送らない（`needs_refit`）。

- 最後に借りた役割と違う
- 前の用途が対局だった（`gameover` の後）
- 送ってある値と違う

合わせ直すときは、前に送って今回送らない名前を申告の順に既定値で送り（`binding::resend`）、今回の値を送り、
`isready` と `usinewgame` を通す。

## 状態（プロセス1本ごと）

| 記号 | 状態 | 判定 |
| --- | --- | --- |
| **K0** | 借りられている | 借り手（詰み探索の `Inner::engine`、対局の `GameSession::engines`、検討の `EngineAnalyzer::engine_id`）が持つ。プールの表に居ない |
| **K1** | 待機中 | `EnginePool::slots` に居る |
| **K2** | 合わせ直し中 | `refit` の中。借り手が待っている |
| **K3** | 合わせ直し中（取り消された） | `refit` が取り消しで返った後、裏のタスクが `readyok` を待っている |
| **K4** | 落とした | レジストリに居ない |

## イベント

| 記号 | イベント | 発生源 |
| --- | --- | --- |
| **P1** | 待機させる（`park`） | 詰み探索が別の重い設定で始めた。検討が別の設定で起動したか、エンジンを外した（`stop` に答えていなければ落とす）。対局を終えた（`close_game` で探索の止め終わりを確認できたとき。確認できなければ落とす）。合わせ直しが取り消された後に通った |
| **P2** | 借りる（`take`）。貸してよい | 借り手が始める |
| **P3** | 合わせ直しが通る | `isready` に `readyok`、`usinewgame` を書けた |
| **P4** | 合わせ直しが失敗する | 書けない、`readyok` の前に閉じた、締切を越えた |
| **P5** | 借り手が取り消す | 次の開始か中止（詰み探索の `Reservation`）。対局は取り消さない |
| **P6** | 待機の上限（`PARK_LIMIT` 60秒）が過ぎる | プールのタスク |
| **P7** | 待機の本数が上限（`MAX_PARKED` 2本）を超える | 別のプロセスを待機させた |
| **P8** | プロセスが自分で終わる | エンジン |
| **P9** | 対局のもう一方の対局者が起動に失敗する | `spawn_players` |

## 表

|        | P1 待機させる | P2 借りる | P3 通る | P4 失敗 | P5 取り消す | P6 60秒 | P7 本数 | P8 終わる | P9 片側の失敗 |
| ------ | ------------- | --------- | ------- | ------- | ----------- | ------- | ------- | --------- | ------------- |
| **K0** | 探索中か閉じていれば落とす → K4 ✓。ほかは → K1 ✓ | — | — | — | — | — | — | 借り手が受ける（詰み探索と対局の今の経路） | 待機させずに落とす → K4 ✓ |
| **K1** | — | → K2。要らなければ何も送らず → K0 ✓ | — | — | — | → K4 ✓ | 古いものから → K4 ✓ | 次の `take` で表から外す → K4 ✓ | — |
| **K2** | — | — | → K0 ✓ | 落とす → K4。借り手は新しく起こす | → K3 ✓ | — | — | P4 と同じ | — |
| **K3** | — | — | → K1 ✓ | 落とす → K4 | — | — | — | P4 と同じ | — |
| **K4** | — | — | — | — | — | — | — | — | — |

✓ は `pool.rs`、`mate_search.rs`、`game/session.rs`、`game/start.rs` のテストが踏む。

- K0×P1: `a_parked_engine_is_lent_to_the_same_role`（詰み探索からは `the_engine_is_kept_for_the_same_settings_and_parked_for_others`、
  対局からは `the_next_game_borrows_the_engine_of_the_closed_game`、検討からは `the_engine_is_kept_for_the_same_settings_and_parked_for_others`）
- K1×P2: `a_parked_engine_is_lent_to_the_same_role`、`a_parked_engine_is_not_lent_across_roles`、`a_different_origin_or_a_replaced_file_is_not_lent`
- K1×P2（何も送らない）: `refitting_to_the_same_values_sends_nothing`
- K2×P3: `refitting_resets_dropped_values_and_sends_ready_and_new_game`、`refitting_after_a_game_or_another_role_sends_ready_again`、`a_light_value_change_is_sent_to_the_same_engine`（詰み探索と検討の両方にある）
- K2×P5 と K3×P3: `a_cancelled_refit_parks_the_engine_once_it_is_ready`
- K1×P6: `an_unused_parked_engine_is_shut_down_after_the_limit`
- K1×P7: `the_oldest_parked_engine_is_shut_down_over_the_limit`
- K1×P8: `an_engine_that_ended_while_parked_is_not_lent`
- K0×P9: `a_borrowed_engine_is_shut_down_when_the_other_fails`

## 不変条件

1. **同じプロセスを2人に貸さない。** 取り出すのは `slots` のロックの下で、取り出したら表から外す
2. **待機しているのは、探索しておらず閉じていないプロセスだけ。** `stop` に答えていないプロセスは借り手が持ったまま
   遅れた答えを待つ（詰み探索は答えないプロセスを落とす。対局は止め終わりを確認できなければ落とす）
3. **取り消しでプロセスを落とさない。** 状態機械は `readyok` を待ったまま残り、来れば待機へ移る（`UsiProtocol::prepare`）。
   盤を速く動かすほど起こし直しが増える形を避ける
4. **送ってある値に、定跡のパスの検査で送った値を入れない。** 入れると、次に合わせ直すとき `BookFile` をエンジンの既定の
   定跡へ戻し、読み込みが走る
