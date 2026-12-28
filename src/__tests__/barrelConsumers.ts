import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";

const LAYERS = ["entities", "features", "widgets"] as const;

const NAMED_EXPORT = /export\s+(?:type\s+)?\{([^}]*)\}/g;

function namesIn(clause: string): string[] {
  return clause
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const alias = / as (\w+)$/.exec(part);
      return alias ? alias[1] : part.replace(/^type\s+/, "");
    })
    .filter((name) => /^[A-Za-z_]\w*$/.test(name));
}

type BarrelExport = { slice: string; name: string };

/**
 * `entities`、`features`、`widgets` のスライスの `index.ts` が、`export { ... }` の形式で公開する名前を返す。
 *
 * `export *` で公開する名前は含まない。`index.ts` がないスライスは対象にしない。
 */
export function namedExports(): BarrelExport[] {
  const found: BarrelExport[] = [];

  for (const layer of LAYERS) {
    const layerDir = join(SRC, layer);
    for (const entry of readdirSync(layerDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;

      let barrel: string;
      try {
        barrel = readFileSync(join(layerDir, entry.name, "index.ts"), "utf8");
      } catch {
        continue;
      }

      for (const [, clause] of barrel.matchAll(NAMED_EXPORT)) {
        for (const name of namesIn(clause)) {
          found.push({ slice: `src/${layer}/${entry.name}`, name });
        }
      }
    }
  }

  return found;
}

type Source = { name: string; body: string };

function repoSources(): Source[] {
  return tsFiles(SRC).map((path) => ({
    name: relative(REPO_ROOT, path),
    body: readFileSync(path, "utf8"),
  }));
}

/**
 * `exports` のうち、スライスの外の `sources` に、1つの語として現れない名前を返す。
 *
 * パスが `slice` の文字列で開始するファイルを、スライスの中として扱う。名前の先頭が同じ別のスライス（`engine` に対する
 * `engine-presets`）も、スライスの中になる。
 *
 * `sources` を省略した場合は、`src/` の `.ts` と `.tsx` の全部のファイルを読み込む。コメントと文字列の中の語も、
 * 使用として数える。
 */
export function unconsumed(exports: BarrelExport[], sources: Source[] = repoSources()) {
  return exports.filter(({ slice, name }) => {
    const word = new RegExp(`\\b${name}\\b`);
    return !sources.some(({ name: path, body }) => {
      if (path.startsWith(slice)) return false;
      return word.test(body);
    });
  });
}
