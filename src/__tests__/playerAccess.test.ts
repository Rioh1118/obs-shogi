import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";
import { codeOf } from "@/__tests__/sourceText";

/**
 * `KifuPlayer` を組む・動かす・観測する呼び出しを `entities/kifu/lib` に閉じる。
 *
 * `goto` に渡す手前の正規化、`getTesuuPointer` の観測値の作り方、棋譜を複製するかの
 * 判断は、どれも1箇所で決まっていないと食い違う。呼び出し側に手書きで写せる形だと、
 * 写した側だけが古い規則のまま残っても誰も気づかない。
 */
const GUARDED = /new KifuPlayer\(|\.goto\(|\.getTesuuPointer\(|\.getForkPointers\(/;

/** `KifuPlayer` に触る関数を持つ側。ここは呼んでよい */
const OWNER = "src/entities/kifu/lib/";

describe("KifuPlayer に触る場所", () => {
  // 読むのは絶対パス。相対にすると `process.cwd()` から解決され、`walk.ts` が
  // 起点を `import.meta.url` で固定した意味が消える（このリポジトリは
  // `.claude/worktrees/` に複数の作業ツリーを持つので、別の木を読みうる）。
  const offenders = tsFiles(SRC, { includeTests: false })
    .map((path) => ({ path, rel: relative(REPO_ROOT, path) }))
    .filter(({ rel }) => !rel.startsWith(OWNER))
    .filter(({ path }) => GUARDED.test(codeOf(readFileSync(path, "utf8"))))
    .map(({ rel }) => rel)
    .sort();

  // 0件を見て緑になる形を止める（正規表現が実装に追随できなくなったら落ちる）
  test("持ち主の側では実際に呼んでいる", () => {
    const owners = tsFiles(SRC, { includeTests: false })
      .filter((path) => relative(REPO_ROOT, path).startsWith(OWNER))
      .filter((path) => GUARDED.test(codeOf(readFileSync(path, "utf8"))));

    expect(owners.length).toBeGreaterThan(0);
  });

  test("entities/kifu/lib の外から呼んでいない", () => {
    expect(offenders).toEqual([]);
  });
});
