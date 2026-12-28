import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";

const OXSHOGI_IMPORT = /from "oxshogi[/"]/;

const RETIRED_IMPORT = /from "(shogi\.js|json-kifu-format|tsshogi)[/"]/;

const OWNERS = ["src/entities/kifu/", "src/entities/game/", "src/shared/lib/shogi/"];

// `searchComment.ts` は、エンジンの読み筋を KIF の表記に変換するために oxshogi を使用する。既知の違反である。
const ALLOWED = ["src/features/game-record/lib/searchComment.ts"];

describe("将棋のライブラリを読む場所", () => {
  const sources = tsFiles(SRC, { includeTests: false }).map((path) => ({
    rel: relative(REPO_ROOT, path),
    text: readFileSync(path, "utf8"),
  }));
  const importing = sources.filter(({ text }) => OXSHOGI_IMPORT.test(text));

  test("値を作る側では実際に読んでいる", () => {
    const owners = importing.filter(({ rel }) => OWNERS.some((owner) => rel.startsWith(owner)));

    expect(owners.length).toBeGreaterThan(0);
  });

  test("値を作る側の外から読んでいない", () => {
    const offenders = importing
      .map(({ rel }) => rel)
      .filter((rel) => !OWNERS.some((owner) => rel.startsWith(owner)))
      .sort();

    expect(offenders).toEqual(ALLOWED);
  });

  test("前の読み手（shogi.js・json-kifu-format・tsshogi）を読まない", () => {
    const offenders = sources.filter(({ text }) => RETIRED_IMPORT.test(text)).map(({ rel }) => rel);

    expect(offenders).toEqual([]);
  });
});
