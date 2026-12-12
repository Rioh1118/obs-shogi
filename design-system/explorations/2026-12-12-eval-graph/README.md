# 評価値のグラフの描き方と操作の見本（2026-12-12）

推移のタブのグラフを、製品のドックと同じ寸法で描き、点に指を置く・押すの操作を試せる1枚。仕様は `docs/spec/features/eval-view.md` の「評価値のグラフ」。

- 指し手と局面は見本の棋譜（`screens/fixtures/main.kif`）から取る。評価値は形を見せるための作り物
- 盤は局面を確かめるための簡単なもので、製品の盤ではない
- 色・太さ・点の大きさは仮。DS に足すときに決める

```bash
cd design-system
node explorations/2026-12-12-eval-graph/build.mjs <出力する HTML の絶対パス>
```
