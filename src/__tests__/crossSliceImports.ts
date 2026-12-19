import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { SRC, scssFiles, tsFiles } from "@/__tests__/walk";

/**
 * **同じ層の別スライスを読む import** を数える検査の本体。
 *
 * `eslint.config.ts` の `no-restricted-imports` は**上位の層**しか禁じない。
 * `entities/A` → `entities/B` は下向きでも上向きでもないので1本も掛からず、
 * `import-x/no-cycle` も輪になるまで黙っている。つまり**増えたことに誰も気づかない**。
 *
 * 横断そのものは禁じない。`entities/game` が `entities/kifu` の型を読むような、
 * 語彙の持ち主がはっきりしている組はある。見たいのは**増えたこと**なので、
 * いまある組を期待値に置いて `toEqual` で突き合わせる。
 * 増えても減っても赤くなる（減ったら期待値を減らす）。
 *
 * 判定はこのモジュールだけが持つ。テスト側に同じ判定を書き写さないこと。
 */

/** 層の名前。`src/` の直下がそのまま層になる */
const LAYERS = ["pages", "widgets", "features", "entities"] as const;

/**
 * いまある同層横断の組。**許可リストではなく期待値。**
 *
 * ここへ足すときは、コミットのメッセージに**なぜその向きなのか**を書くこと。
 * 「型を読みたいから」は理由にならない —— 共有したい型は共有できる位置まで下げる。
 */
export const CROSS_SLICE_INVENTORY: readonly string[] = [
  "entities/ai-library -> entities/file-tree",
  "entities/analysis -> entities/engine",
  "entities/engine-presets -> entities/app-config",
  "entities/engine-presets -> entities/engine",
  "entities/file-tree -> entities/app-config",
  "entities/file-tree -> entities/kifu",
  "entities/game -> entities/game-session",
  "entities/game -> entities/kifu",
  "entities/game-session -> entities/engine",
  // 候補手とエンジンの設定の型、利用者の値を送る形。詰み探索もエンジンを動かす（向きは `analysis` と同じ）
  "entities/mate-search -> entities/engine",
  "entities/position -> entities/kifu",
  "entities/search -> entities/kifu",

  // 親のモーダル（ファイル作成の対話）が中身（組むタブ）を描く。**この向きだけ。**
  // 逆を作ると `import/no-cycle` が落ちる。組むタブは親のモーダルを知らないので、
  // タブの切り替えも保存先も親のモーダルから prop で降りてくる
  "features/create-file -> features/position-editor",
];

/**
 * 互いを読み合っている組。**1組も認めない。**
 *
 * 往復は `import/no-cycle` が拾わない（**輪になるまで黙っている**）。輪でなくても、
 * 2スライスが互いを読む形は「どちらが依存される側か」を消してしまう。片方の向きを消すのが直し方。
 */
export function mutualEdges(edges: ReadonlySet<string>): string[] {
  return [...edges]
    .filter((edge) => {
      const [from, to] = edge.split(" -> ");
      return edges.has(`${to} -> ${from}`);
    })
    .sort();
}

/**
 * ソースが名指す `@/` 始まりの指定子。
 *
 * `import ... from` だけを見ない。4つとも同じ辺を作る。
 *
 * - `export ... from` —— 再エクスポート
 * - `import(...)` —— 遅延読み込み
 * - `import "@/..."` —— 束縛を持たない読み込み（TS が SCSS を読むときの形）
 * - `@use "@/..."` / `@forward "@/..."` —— SCSS が SCSS を読む形。
 *   `import` の綴りを1つも含まないので、TS の形だけを見る走査は**黙って見逃す**
 *
 * 1つでも落とすと、綴りを変えるだけで期待値との突き合わせを迂回できる。
 */
export function aliasSpecifiersIn(source: string): string[] {
  const out: string[] = [];
  for (const m of source.matchAll(/from\s*"(@\/[^"]+)"/g)) out.push(m[1]!);
  for (const m of source.matchAll(/import\(\s*"(@\/[^"]+)"/g)) out.push(m[1]!);
  for (const m of source.matchAll(/import\s+"(@\/[^"]+)"/g)) out.push(m[1]!);
  for (const m of source.matchAll(/@(?:use|forward)\s+"(@\/[^"]+)"/g)) out.push(m[1]!);
  return out;
}

/** 指定子を `層/スライス` に寄せる。層でもスライスでもない綴り（`@/index.scss`）は null */
export function sliceOf(specifier: string): string | null {
  const m = /^@\/([a-z-]+)\/([A-Za-z0-9_.-]+)/.exec(specifier);
  if (!m) return null;
  const [, layer, slice] = m;
  if (!(LAYERS as readonly string[]).includes(layer!)) return null;
  return `${layer}/${slice}`;
}

/**
 * 1ファイルが作る同層横断の辺。
 *
 * `self` は読んでいる側の `層/スライス`。自分自身と、別の層への import は返さない。
 */
export function crossSliceEdgesIn(source: string, self: string): string[] {
  const selfLayer = self.split("/")[0];
  return aliasSpecifiersIn(source)
    .map(sliceOf)
    .filter((target): target is string => target !== null)
    .filter((target) => target.split("/")[0] === selfLayer && target !== self)
    .map((target) => `${self} -> ${target}`);
}

/**
 * SCSS が上の層を読んでいる箇所。
 *
 * **lint は SCSS を1本も見ない。** `eslint.config.ts` の `no-restricted-imports` は
 * `.ts` / `.tsx` に限られているので、`entities/` の SCSS が上の層を `@use` しても
 * 緑のまま通る。レイヤを跨ぐ SCSS の `@use` は現に在る（盤の幾何）ので、
 * 向きだけを見る検査がここに要る。
 *
 * 返すのは `読み手のファイル -> 読まれた層/スライス` の並び。空であること。
 */
export function upwardScssEdges(): string[] {
  const out: string[] = [];

  for (const layer of LAYERS) {
    const layerDir = join(SRC, layer);
    if (!existsSync(layerDir)) continue;
    const depth = LAYERS.indexOf(layer);

    for (const file of scssFiles(layerDir, { includeTests: false })) {
      for (const specifier of aliasSpecifiersIn(readFileSync(file, "utf8"))) {
        const target = sliceOf(specifier);
        if (!target) continue;
        const targetLayer = target.split("/")[0] as (typeof LAYERS)[number];
        // 一覧は上から下へ並ぶ。添字が小さいほうが上の層
        if (LAYERS.indexOf(targetLayer) < depth) {
          out.push(`${file.slice(SRC.length + 1)} -> ${target}`);
        }
      }
    }
  }

  return out.sort();
}

type CrossSliceScan = {
  /** 組ごとの import 文の数 */
  edges: Map<string, number>;
  /** 歩いたファイルの数。0 なら走査が壊れている */
  files: number;
};

/**
 * `src/` を歩いて同層横断の辺を集める。
 *
 * **`__tests__` は外す。** テストは別スライスの作りかけを組み立てて食わせるのが仕事で、
 * そこを数えると「実装が増やした辺」と「テストが読んだ辺」が混ざる。
 * `walk.ts` の既定（含める）から外すのはこの理由。
 *
 * **`.scss` も歩く。** レイヤを跨ぐ `@use "@/..."` は `no-restricted-imports`
 * （`.ts` / `.tsx` のみ）に1本も掛かっていないので、SCSS を落とすと
 * 期待値との突き合わせを迂回する経路がそのまま残る。
 */
export function scanCrossSliceImports(): CrossSliceScan {
  const edges = new Map<string, number>();
  let files = 0;

  for (const layer of LAYERS) {
    const layerDir = join(SRC, layer);
    if (!existsSync(layerDir)) continue;

    for (const entry of readdirSync(layerDir, { withFileTypes: true })) {
      // 層の直下の `__tests__` はスライスではなく、層のテストの置き場
      if (!entry.isDirectory() || entry.name === "__tests__") continue;
      const self = `${layer}/${entry.name}`;

      const sliceDir = join(layerDir, entry.name);
      for (const file of [
        ...tsFiles(sliceDir, { includeTests: false }),
        ...scssFiles(sliceDir, { includeTests: false }),
      ]) {
        files++;
        for (const edge of crossSliceEdgesIn(readFileSync(file, "utf8"), self)) {
          edges.set(edge, (edges.get(edge) ?? 0) + 1);
        }
      }
    }
  }

  return { edges, files };
}
