# kifu-headers — 棋譜のヘッダの読み書き

棋譜のヘッダ（対局者・棋戦・日付など）を、obs-shogi が使う読み手と書き手がどう扱うかの事実。
方針は `docs/spec/features/kifu-metadata.md` が持つ。

| ファイル | 中身 |
| --- | --- |
| [header-round-trip.md](header-round-trip.md) | 欄ごとに、KIF・KI2・CSA・JKF で書いて読み戻したときに残るか（2026-12-07） |

## 引用元とライセンス

- tsshogi（`sunfish-shogi/tsshogi`）: MIT。行番号は `node_modules/tsshogi/dist/esm/` の配布物のもの
- shogi-kifu-converter（`Rioh1118/shogi-kifu-converter-obsshogi`）: MIT

どちらもコードを逐語では載せず、欄の名前と行番号だけを引く。
