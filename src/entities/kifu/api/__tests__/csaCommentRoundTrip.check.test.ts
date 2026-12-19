import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { parseKifuContentToJKF } from "@/entities/kifu/api/parse";

/**
 * CSA で保存を何回くり返しても、コメントが同じ本文のまま残る。
 *
 * 保存の CSA は Rust の変換クレートが書き、開くのは tsshogi。両方を1つの fixture に繋ぐ:
 * Rust の `csa_for_viewer_matches_the_shared_round_trip` が `jkf` から `csa` を書くことを見て、
 * ここが `source` と `csa` のどちらを読んでも `jkf` になることを見る。
 */
const FIXTURE = resolve(
  __dirname,
  "../../../../../src-tauri/tests/fixtures/csa_comment_round_trip.json",
);

const { source, jkf, csa } = JSON.parse(readFileSync(FIXTURE, "utf8")) as {
  source: string[];
  jkf: JKFData;
  csa: string[];
};

describe("CSA のコメントの保存と開き直し", () => {
  test("他のソフトが書いた `'*` と `'**` のコメントを読む", () => {
    expect(parseKifuContentToJKF(source.join("\n"), "csa")).toEqual(jkf);
    expect(jkf.moves[1].comments).toEqual(["ここに研究メモ", "* 30 -3334FU"]);
  });

  test("保存した CSA を開き直すと、同じ棋譜に戻る", () => {
    expect(parseKifuContentToJKF(`${csa.join("\n")}\n`, "csa")).toEqual(jkf);
  });
});
