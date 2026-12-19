import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { parseKifuContentToJKF } from "@/entities/kifu/api/parse";
import { createInitialJKFData } from "@/entities/kifu/lib/createInitialJKFData";
import type { KifuCreationOptions } from "@/entities/kifu/model/kifu";

/**
 * 新規作成した直後の0手の棋譜を、画面が開ける。
 *
 * 本文を書くのは Rust の変換クレートで、開くのは tsshogi と `firstLineOutsideMovelessKifu`。
 * 両方を1つの fixture に繋ぐ: Rust の `new_kifu_fixture_matches_what_create_writes` が
 * `files` を新規作成の本文と比べ、ここが `files` を開く。
 */
const FIXTURE = resolve(__dirname, "../../../../../src-tauri/tests/fixtures/new_kifu_files.json");

type NewKifuCase = {
  label: string;
  gameInfo: KifuCreationOptions["gameInfo"];
  comment?: string;
  initialPosition: KifuCreationOptions["initialPosition"];
  jkf: { moves: { comments?: string[] }[] };
  files: Record<"kif" | "ki2" | "csa", string[]>;
};

const { cases } = JSON.parse(readFileSync(FIXTURE, "utf8")) as { cases: NewKifuCase[] };

describe("新規作成した直後の0手の棋譜", () => {
  test("fixture に4つ以上の形がある", () => {
    expect(cases.length).toBeGreaterThanOrEqual(4);
  });

  test.each(cases)("$label: fixture の jkf は作成画面が組むものと同じ", (c) => {
    const options: KifuCreationOptions = {
      fileName: "新規",
      format: "kif",
      gameInfo: c.gameInfo,
      comment: c.comment,
      initialPosition: c.initialPosition,
    };
    expect(createInitialJKFData(options)).toEqual(c.jkf);
  });

  test.each(
    cases.flatMap((c) => (["kif", "ki2", "csa"] as const).map((format) => ({ ...c, format }))),
  )(
    "$label の $format: 開けて、0手で、メモが開始局面のコメントに残る",
    ({ files, format, jkf: expected }) => {
      const jkf = parseKifuContentToJKF(`${files[format].join("\n")}\n`, format);
      expect(jkf.moves).toHaveLength(1);
      expect(jkf.moves[0].comments).toEqual(expected.moves[0].comments);
    },
  );
});
