import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { parseKifu } from "@/entities/kifu/api/parse";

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
    expect(parseKifu(source.join("\n"), "csa")).toEqual(jkf);
    expect(jkf.moves[1].comments).toEqual(["ここに研究メモ", "* 30 -3334FU"]);
  });

  test("保存した CSA を開き直すと、同じ棋譜に戻る", () => {
    expect(parseKifu(`${csa.join("\n")}\n`, "csa")).toEqual(jkf);
  });
});
