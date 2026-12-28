import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { SRC, scssFiles, tsFiles } from "@/__tests__/walk";

const LAYERS = ["pages", "widgets", "features", "entities"] as const;

/**
 * 同じレイヤーの別のスライスを読み込む組の一覧。形式は `<読み込むスライス> -> <読み込まれるスライス>` である。
 *
 * 実際の組と一致しない場合は、増えた場合も減った場合も `crossSliceImports.test.ts` が失敗する。
 */
export const CROSS_SLICE_INVENTORY: readonly string[] = [
  "entities/engine-files -> entities/file-tree",
  "entities/analysis -> entities/engine",
  "entities/engine-presets -> entities/app-config",
  "entities/engine-presets -> entities/engine",
  "entities/file-tree -> entities/app-config",
  "entities/file-tree -> entities/kifu",
  "entities/game -> entities/game-session",
  "entities/game -> entities/kifu",
  "entities/game-session -> entities/engine",
  // 詰み探索は、エンジンの候補手の型と、エンジンの設定の型と、設定の値を変換する関数を使用する。
  "entities/mate-search -> entities/engine",
  "entities/position -> entities/kifu",
  "entities/search -> entities/kifu",

  // 棋譜を作成するモーダルは、局面を編集するコンポーネントを、タブの内容として表示する。
  "features/create-file -> features/position-editor",
];

/** 2つのスライスが互いを読み込む組を返す。1つの組について、両方の方向を含む */
export function mutualEdges(edges: ReadonlySet<string>): string[] {
  return [...edges]
    .filter((edge) => {
      const [from, to] = edge.split(" -> ");
      return edges.has(`${to} -> ${from}`);
    })
    .sort();
}

/**
 * ソースコードが読み込む、`@/` で開始するモジュール指定子を返す。重複を除かない。
 *
 * 対象は、`from` がある import と export、`import()`、束縛がない import、SCSS の `@use` と `@forward` である。
 * 二重引用符で囲んだ指定子だけを検出する。
 */
export function aliasSpecifiersIn(source: string): string[] {
  const out: string[] = [];
  for (const m of source.matchAll(/from\s*"(@\/[^"]+)"/g)) out.push(m[1]!);
  for (const m of source.matchAll(/import\(\s*"(@\/[^"]+)"/g)) out.push(m[1]!);
  for (const m of source.matchAll(/import\s+"(@\/[^"]+)"/g)) out.push(m[1]!);
  for (const m of source.matchAll(/@(?:use|forward)\s+"(@\/[^"]+)"/g)) out.push(m[1]!);
  return out;
}

/**
 * モジュール指定子を `<レイヤー>/<スライス>` の形式に変換する。
 *
 * `pages`、`widgets`、`features`、`entities` の中のファイルではない場合は、`null` を返す。
 */
export function sliceOf(specifier: string): string | null {
  const m = /^@\/([a-z-]+)\/([A-Za-z0-9_.-]+)/.exec(specifier);
  if (!m) return null;
  const [, layer, slice] = m;
  if (!(LAYERS as readonly string[]).includes(layer!)) return null;
  return `${layer}/${slice}`;
}

/**
 * 1つのファイルが読み込む、同じレイヤーの別のスライスを、`CROSS_SLICE_INVENTORY` と同じ形式で返す。
 *
 * `self` には、そのファイルのスライスを `<レイヤー>/<スライス>` の形式で渡す。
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
 * 上のレイヤーを読み込む SCSS のファイルを、`<src からの相対パス> -> <レイヤー>/<スライス>` の形式で返す。
 *
 * `__tests__` のファイルは対象にしない。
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
        if (LAYERS.indexOf(targetLayer) < depth) {
          out.push(`${file.slice(SRC.length + 1)} -> ${target}`);
        }
      }
    }
  }

  return out.sort();
}

type CrossSliceScan = {
  edges: Map<string, number>;
  files: number;
};

/**
 * `pages`、`widgets`、`features`、`entities` の `.ts`、`.tsx`、`.scss` のファイルから、同じレイヤーの別のスライスを
 * 読み込む組を集計する。
 *
 * `edges` は組ごとの読み込みの数、`files` は読み込んだファイルの数である。`__tests__` のファイルは対象にしない。
 */
export function scanCrossSliceImports(): CrossSliceScan {
  const edges = new Map<string, number>();
  let files = 0;

  for (const layer of LAYERS) {
    const layerDir = join(SRC, layer);
    if (!existsSync(layerDir)) continue;

    for (const entry of readdirSync(layerDir, { withFileTypes: true })) {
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
