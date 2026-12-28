import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { importCSA, importJKFString, importKI2, importKIF, type Record } from "tsshogi";
import type { JKFData } from "@/entities/kifu/model/jkf";
import type { KifuFormat } from "@/entities/kifu/model/kifu";

const FIXTURE = resolve(
  __dirname,
  "../../../../../src-tauri/tests/fixtures/kifu_save_round_trip.json",
);

type Saved = { jkf: JKFData; saved: string[] };

const { opened, samples, edits } = JSON.parse(readFileSync(FIXTURE, "utf8")) as {
  opened: { [format in KifuFormat]: Saved };
  samples: { [name: string]: Saved & { format: KifuFormat } };
  edits: { [name: string]: Saved };
};

const IMPORTERS: { [format in KifuFormat]: (text: string) => Record | Error } = {
  kif: importKIF,
  ki2: importKI2,
  csa: importCSA,
  jkf: importJKFString,
};

function treeOf(record: Record | Error): string {
  if (record instanceof Error) throw record;
  return record.usen[0];
}

const cases: [string, KifuFormat, Saved][] = [
  ...Object.entries(opened).map(([format, saved]): [string, KifuFormat, Saved] => [
    `${format} を開いて保存した本文`,
    format as KifuFormat,
    saved,
  ]),
  ...Object.entries(samples).map(([name, sample]): [string, KifuFormat, Saved] => [
    `題材 ${name}`,
    sample.format,
    sample,
  ]),
  ...Object.entries(edits).map(([name, edit]): [string, KifuFormat, Saved] => [
    `編集 ${name}`,
    "kif",
    edit,
  ]),
];

describe("前の版の読み手が、新しい版で保存した本文を開ける", () => {
  test.each(cases)("%s", (_, format, { jkf, saved }) => {
    const reopened = treeOf(IMPORTERS[format](`${saved.join("\n")}\n`));

    expect(reopened).toBe(treeOf(importJKFString(JSON.stringify(jkf))));
  });

  test("fixture の3つの欄を全部並べている", () => {
    expect(cases).toHaveLength(
      Object.keys(opened).length + Object.keys(samples).length + Object.keys(edits).length,
    );
    expect(Object.keys(edits).length).toBeGreaterThan(0);
  });
});
