# 対局の規則をエンジンへ伝える項目（2026-12-09）

**対局の規則（入玉の規則・引き分けにする手数）を、エンジンがどの `option` で受けるか**の事実。方針は書かない。

## 申告

手元の2版に `usi` を送り、`usiok` までの行を `raw/` に残した。`Threads` などは既定のまま。

| エンジン | 申告の写し | `option` の行数 |
| --- | --- | --- |
| やねうら王 NNUE V9.00Git（`YaneuraOu_NNUE_halfkp_768x2_16_64-V900Git_APPLEM1`） | `raw/usi-options-v900.txt` | 39 |
| やねうら王 SFNN V9.90DEV（`YaneuraOu_SFNN_halfka2_1024_7_64_k3k3-V990DEV_APPLEM1`） | `raw/usi-options-v990dev.txt` | 40 |

規則に関わる行は2版で同じ [確定]。

```text
option name MaxMovesToDraw type spin default 0 min 0 max 100000
option name EnteringKingRule type combo default CSARule27 var NoEnteringKing var CSARule24 var CSARule24H var CSARule27 var CSARule27H var TryRule
```

ほかに、引き分けの評価（`DrawValueBlack` / `DrawValueWhite`、既定 -2）、投了の閾値（`ResignValue`、既定 99999）、
時間の使い方（`NetworkDelay` 120 / `NetworkDelay2` 1120 / `MinimumThinkingTime` 2000 / `SlowMover` 100）を申告する [確定]。

## 値の意味（ソース）

版: `yaneurao/YaneuraOu` `6c366c391b9ad2818d4df59902bbf8d007941c9f`（2026-12-08 コミット）。手元の2版はこれより古い。

- `EnteringKingRule` の綴りと意味（`source/types.h:1114-1122`、`source/types.cpp:110-111`）[確定]

  | 綴り | ソースの注記 |
  | --- | --- |
  | `NoEnteringKing` | 入玉ルールなし |
  | `CSARule24` | 24点法（31点以上で宣言勝ち） |
  | `CSARule24H` | 24点法、駒落ち対応 |
  | `CSARule27` | 27点法 = CSA ルール（先手28点、後手27点） |
  | `CSARule27H` | 27点法、駒落ち対応 |
  | `TryRule` | トライルール |

- `MaxMovesToDraw` は 0 のとき内部で 100000 に置き換える（`source/engine/yaneuraou-engine/yaneuraou-search.cpp:194-199`）[確定]。
  比べる相手は `pos.game_ply()`（同 186・2321・4425 行）[確定]。`game_ply` が SFEN の手数の欄から数え始めるか、
  `moves` の数だけかは、このファイルでは確かめていない [未確認]
- 宣言の条件を満たすとエンジンは `bestmove win` を返す（`docs/spec/features/game-play.md` が引く挙動。
  この調査では実行して確かめていない）[未確認]

## 調べていない相手

- **zermelo、DL 系（dlshogi 系）、詰将棋エンジン** の規則の申告。手元に無いか、今回は送っていない
- 規則の項目名は USI の原典にも将棋所の解説にも無い（`research/usi-spec/01-usi-original.md` の予約名の表に無い）。
  **項目名はエンジンごとの申告で、標準の名前は無い** [推定]（根拠: 予約名 `USI_*` に規則の項目が無い）
