import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";

/**
 * 将棋のライブラリを読むファイルを、値を作る側に閉じる。
 *
 * 画面とロジックは `src/shared/lib/shogi/values.ts` の型と、自前の盤（`src/shared/lib/shogi/board.ts`）を読む。
 * ライブラリを替えるとき（`docs/MIGRATION.md`）に、値を作る側だけを替えれば済むようにするため。
 *
 * 許可の一覧（`ALLOWED`）と一致するかを見る。**減らすのはよいが増やさない。** 許可している1つは、対局の読み筋をコメントに書く所。
 */
const OXSHOGI_IMPORT = /from "oxshogi[/"]/;

/** 前の読み手。tsshogi は、新しい版で書いた本文を前の版が読めるかを見るテストのためだけに残す */
const RETIRED_IMPORT = /from "(shogi\.js|json-kifu-format|tsshogi)[/"]/;

/** 値を作る側。ここは oxshogi を読んでよい */
const OWNERS = ["src/entities/kifu/", "src/entities/game/", "src/shared/lib/shogi/"];

/** 既知の違反。基準線であって正しさの宣言ではない */
const ALLOWED = ["src/features/game-record/lib/searchComment.ts"];

describe("将棋のライブラリを読む場所", () => {
  const sources = tsFiles(SRC, { includeTests: false }).map((path) => ({
    rel: relative(REPO_ROOT, path),
    text: readFileSync(path, "utf8"),
  }));
  const importing = sources.filter(({ text }) => OXSHOGI_IMPORT.test(text));

  // 0件を見て緑になる形を止める（正規表現が import の書き方に追随できなくなったら落ちる）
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
