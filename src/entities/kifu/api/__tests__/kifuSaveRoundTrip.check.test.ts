import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import type { JKFData } from "@/entities/kifu/model/jkf";
import type { KifuFormat } from "@/entities/kifu/model/kifu";
import { parseKifuContentToJKF } from "@/entities/kifu/api/parse";

const FIXTURE = resolve(
  __dirname,
  "../../../../../src-tauri/tests/fixtures/kifu_save_round_trip.json",
);

const { opened, samples } = JSON.parse(readFileSync(FIXTURE, "utf8")) as {
  opened: Record<KifuFormat, { source: string[]; jkf: JKFData; saved: string[] }>;
  samples: Record<
    string,
    { format: KifuFormat; origin: string; source: string[]; jkf: JKFData; saved: string[] }
  >;
};

const text = (lines: string[]) => `${lines.join("\n")}\n`;

describe.each(Object.entries(opened))("%s を開いて保存する", (format, { source, jkf, saved }) => {
  test("元のファイルを開くと、fixture の JKF になる", () => {
    expect(parseKifuContentToJKF(text(source), format as KifuFormat)).toEqual(jkf);
  });

  test("保存した本文を開き直すと、同じ JKF に戻る", () => {
    expect(parseKifuContentToJKF(text(saved), format as KifuFormat)).toEqual(jkf);
  });
});

test("4つの形式を全部並べている", () => {
  expect(Object.keys(opened).sort()).toEqual(["csa", "jkf", "ki2", "kif"]);
});

describe.each(Object.entries(samples))("題材 %s を開いて保存する", (_, sample) => {
  const { format, origin, source, jkf, saved } = sample;

  test("出所を書いてある", () => {
    expect(typeof origin).toBe("string");
    expect(origin).not.toBe("");
  });

  test("元のファイルを開くと、fixture の JKF になる", () => {
    expect(parseKifuContentToJKF(text(source), format)).toEqual(jkf);
  });

  test("保存した本文を開き直すと、同じ JKF に戻る", () => {
    expect(parseKifuContentToJKF(text(saved), format)).toEqual(jkf);
  });
});
