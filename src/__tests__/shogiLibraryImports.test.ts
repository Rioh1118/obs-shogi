import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { REPO_ROOT, SRC, tsFiles } from "./walk";

/**
 * 棋譜と盤のライブラリ（`shogi.js`・`json-kifu-format`）を読むファイルを、値を作る側に閉じる。
 *
 * 画面とロジックは `src/shared/lib/shogi/values.ts` の型を読む。ライブラリを替えるとき（oxshogi への移行、
 * `docs/MIGRATION.md`）に、値を作る側の写しだけを替えれば済むようにするため。
 *
 * 許可の一覧（`ALLOWED`）と一致するかを見る。**減らすのはよいが増やさない。** 許可している3つは、対局の記録の書き手（周3 で版の操作に
 * 替える）、局面の編集の駒を `Piece` で持つ所、開始局面を再生器から読む所。
 */
const LIBRARY_IMPORT = /from "(shogi\.js|json-kifu-format)[/"]/;

/** 値を作る側。ここはライブラリを読んでよい */
const OWNERS = ["src/entities/kifu/", "src/entities/game/", "src/entities/position/lib/"];

/** 既知の違反。基準線であって正しさの宣言ではない */
const ALLOWED = [
  "src/features/game-record/lib/recordBook.ts",
  "src/features/position-editor/model/usePositionDraft.ts",
  "src/widgets/game-start/lib/startPosition.ts",
];

describe("棋譜と盤のライブラリを読む場所", () => {
  const importing = tsFiles(SRC, { includeTests: false })
    .map((path) => ({ path, rel: relative(REPO_ROOT, path) }))
    .filter(({ path }) => LIBRARY_IMPORT.test(readFileSync(path, "utf8")));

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
});
