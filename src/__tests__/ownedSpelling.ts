import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";
import { hitsIn } from "@/__tests__/sourceText";

/** 特定のファイルだけに記載してよいコードについての、1つの規則 */
export type OwnedSpelling = {
  /** `describe` に表示する名前 */
  readonly name: string;
  /** `owners` 以外のファイルに記載してはならないコード。`hitsIn` に渡すので、`g` フラグを指定しない */
  readonly pattern: RegExp;
  /** `pattern` を記載してよいファイル。リポジトリのルートからの相対パスで指定する */
  readonly owners: readonly string[];
};

const read = (rel: string) => readFileSync(join(REPO_ROOT, rel), "utf8");

/**
 * 規則ごとに、`owners` 以外のファイルに `pattern` がないことと、`owners` の全部のファイルに `pattern` が
 * あることを検査するテストを登録する。
 *
 * 対象は `src/` の `.ts` と `.tsx` のファイルである。`__tests__` のファイルと、コメントの中の記載は対象にしない。
 */
export function describeOwnedSpellings(rules: readonly OwnedSpelling[]) {
  describe.each(rules)("$name", ({ pattern, owners: ownerTuple }) => {
    const owners: string[] = [...ownerTuple];

    test("持ち主の外では書いていない", () => {
      const offenders = tsFiles(SRC, { includeTests: false })
        .map((path) => relative(REPO_ROOT, path))
        .filter((rel) => !owners.includes(rel))
        .flatMap((rel) => hitsIn(rel, read(rel), pattern))
        .sort();

      expect(offenders).toEqual([]);
    });

    test.each(owners)("%s では実際に書いている", (rel) => {
      expect(
        hitsIn(rel, read(rel), pattern).length > 0,
        `${rel} からこの綴りが消えたなら、owners から外して検査を減らすこと`,
      ).toBe(true);
    });
  });
}
