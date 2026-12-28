import { readdirSync, readFileSync } from "node:fs";
import { SRC, tsFiles } from "@/__tests__/walk";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const HERE = join(SRC, "__tests__");

function layers(): string[] {
  return readdirSync(SRC, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== "__tests__")
    .map((entry) => entry.name);
}

function appReference(names: string[]): RegExp {
  return new RegExp(`["'\`]@/(${names.join("|")})\\b`, "g");
}

const TESTS_DIR_IMPORT = /["'`]@\/__tests__\/[^"'`]*/g;

const NODE_SCAN =
  /(?:from\s+|import\s*\(\s*|require\s*\(\s*)["'`](?:node:)?(?:fs|path|url|os|child_process|module)(?:\/[\w-]+)?["'`]/g;

const TOP_DOWN = ["app", "pages", "widgets", "features", "entities", "shared"];

// `assets` には画像のファイルだけを配置するので、import の方向の規則の対象ではない。
const NOT_A_LAYER = ["assets"];

function upperLayers(name: string): string[] {
  const at = TOP_DOWN.indexOf(name);
  return at <= 0 ? [] : TOP_DOWN.slice(0, at);
}

describe("レイヤの向き（静的 import の外）", () => {
  it("動的 import と vi.mock も下向きだけ", () => {
    const offenders: string[] = [];

    for (const layer of TOP_DOWN) {
      const upper = upperLayers(layer);
      if (upper.length === 0) continue;

      const pattern = new RegExp(`["'\`]@/(${upper.join("|")})\\b`, "g");
      for (const file of tsFiles(join(SRC, layer))) {
        for (const match of readFileSync(file, "utf8").matchAll(pattern)) {
          offenders.push(`${relative(SRC, file)}  ${match[0]}`);
        }
      }
    }

    expect(
      offenders,
      [
        "上のレイヤを読んでいる。lint は静的 import しか見ないので素通りする。",
        "その性質が上のレイヤのものなら、テストごとそちらへ置くこと。",
        ...offenders,
      ].join("\n"),
    ).toEqual([]);
  });

  it("レイヤの一覧が src/ の実体と合っている", () => {
    const unknown = layers().filter(
      (name) => !TOP_DOWN.includes(name) && !NOT_A_LAYER.includes(name),
    );

    expect(unknown, ["src/ に知らないディレクトリがある。", ...unknown].join("\n")).toEqual([]);
    expect(TOP_DOWN.filter((name) => !layers().includes(name))).toEqual([]);
  });
});

describe("レイヤに依存しない検査の置き場", () => {
  it("src/__tests__ がアプリのコードを参照しない", () => {
    const pattern = appReference(layers());
    const scanned = tsFiles(HERE);
    expect(scanned.length, "src/__tests__ を歩けていない").toBeGreaterThan(8);

    const offenders = scanned.flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(pattern)].map(
        (match) => `${relative(HERE, file)}  ${match[0]}`,
      ),
    );

    expect(
      offenders,
      [
        "src/__tests__ はレイヤに依存しない検査だけを置く場所。",
        "静的 import は lint が止めるが、動的 import と vi.mock は素通りする。",
        ...offenders,
      ].join("\n"),
    ).toEqual([]);
  });

  it("本番のモジュールが検査の道具を読まない", () => {
    const production = tsFiles(SRC, { includeTests: false });
    expect(production.length, "本番のモジュールを歩けていない").toBeGreaterThan(50);

    const offenders = production.flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(TESTS_DIR_IMPORT)].map(
        (match) => `${relative(SRC, file)}  ${match[0]}`,
      ),
    );

    expect(
      offenders,
      [
        "本番のモジュールが `@/__tests__/` を読んでいる。",
        "走査の道具は `node:fs` を掴むので、読むのはテストからだけ。",
        ...offenders,
      ].join("\n"),
    ).toEqual([]);
  });

  it("スライス側の走査器は `.check` を名乗る", () => {
    const scanners = tsFiles(SRC, { includeTests: true })
      .filter((file) => !relative(SRC, file).startsWith("__tests__"))
      .filter((file) => {
        const body = readFileSync(file, "utf8");
        return body.match(TESTS_DIR_IMPORT) !== null || body.match(NODE_SCAN) !== null;
      });

    expect(scanners.length, "スライス側の走査器を1本も拾えていない").toBeGreaterThan(0);

    const unnamed = scanners
      .map((file) => relative(SRC, file))
      .filter((rel) => !/\.check\.test\.tsx?$/.test(rel));

    expect(
      unnamed,
      "スライスに置く走査器は `*.check.test.ts` と名乗ること（`checkTable` が表への行を要求する）",
    ).toEqual([]);
  });
});
