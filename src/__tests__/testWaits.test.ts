import { describeOwnedSpellings } from "@/__tests__/ownedSpelling";

/**
 * 解析の待ちの寸法を縮める関数を、テストの中に閉じる。
 *
 * `shortenWaits`（`src/entities/analysis/model/waits.ts`）は本番モジュールに置いた
 * 公開関数で、呼ぶと寸法が `TEST_SCALE` 分の1に落ちる（値は `waits.ts`。**ここに写さない**）。
 * **本番のどこかが呼ぶと、盤を動かしたときの間引きが縮み**、連打のたびにエンジンへ
 * 開始をもう一度頼む。
 *
 * 寸法そのものを引く `waits()` は本番が呼んでよい（`provider.tsx` と
 * `useResultFlush.ts` が呼ぶ）。**縮める側だけを閉じる。**
 *
 * `waits.ts` のヘッダは「呼んでよいのはテストだけ」と書いている。**文は守らせない**
 * ——本番から1行呼ばれても tsc も lint も止めないので、綴りで止める。
 */
const RULES = [
  {
    name: "shortenWaits の綴り",
    pattern: /\bshortenWaits\b/,
    owners: ["src/entities/analysis/model/waits.ts"],
  },
] as const;

describeOwnedSpellings(RULES);
