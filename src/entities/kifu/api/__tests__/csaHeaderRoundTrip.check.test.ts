import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { parseKifuContentToJKF, parseKifuStringToJKF } from "@/entities/kifu/api/parse";

/**
 * CSA で保存を何回くり返しても、ヘッダの欄が同じ名前と値のまま残る。
 *
 * 保存の CSA は Rust の変換クレートが書き、開くのは tsshogi。両方を1つの fixture に繋ぐ:
 * Rust の `csa_header_matches_the_shared_round_trip` が `jkf` から `csa` を書くことを見て、
 * ここが `source` と `csa` のどちらを読んでも `jkf` になることを見る。
 */
const FIXTURE = resolve(
  __dirname,
  "../../../../../src-tauri/tests/fixtures/csa_header_round_trip.json",
);

const { source, jkf, csa } = JSON.parse(readFileSync(FIXTURE, "utf8")) as {
  source: string[];
  jkf: JKFData;
  csa: string[];
};

describe("CSA のヘッダの保存と開き直し", () => {
  test("他のソフトが書いた `$EVENT` を棋戦の欄で読み、表題の欄に入れない", () => {
    const read = parseKifuContentToJKF(source.join("\n"), "csa");
    expect(read).toEqual(jkf);
    expect(read.header?.["棋戦"]).toBe("竜王戦");
    expect(read.header).not.toHaveProperty("表題");
  });

  test("形式を判定して読んでも、`$EVENT` は棋戦の欄に入る", () => {
    expect(parseKifuStringToJKF(source.join("\n"))).toEqual({ detectedFormat: "csa", jkf });
  });

  test("保存した CSA を開き直すと、同じ棋譜に戻る", () => {
    expect(parseKifuContentToJKF(`${csa.join("\n")}\n`, "csa")).toEqual(jkf);
  });
});
