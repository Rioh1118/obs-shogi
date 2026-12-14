import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { importCSA, importJKFString, importKI2, importKIF, type Record } from "tsshogi";
import type { JKFData } from "@/entities/kifu/model/jkf";
import type { KifuFormat } from "@/entities/kifu/model/kifu";

/**
 * 新しい版で保存した本文を、前の版の読み手（tsshogi）が開けて、同じ手の木になる。
 *
 * 利用者が新しい版で保存したファイルを、前の版（安定版）で開き直すことがある。保存の本文は
 * oxshogi が書き（Rust）、前の版はそれを tsshogi で読む。共有の fixture の `saved`（今の書き手の本文）を
 * tsshogi で読んだ木と、`jkf`（書く前の棋譜）を tsshogi で読んだ木を、USEN（手の木を1本の文字列に
 * したもの。コメントとヘッダは入らない）で比べる。
 *
 * 移行の比べ（`docs/MIGRATION.md` の「自動の比べ」の5）。最後の周を載せた安定版を1つ出した後に、
 * tsshogi と一緒に消す。
 */
const FIXTURE = resolve(
  __dirname,
  "../../../../../src-tauri/tests/fixtures/kifu_save_round_trip.json",
);

type Saved = { jkf: JKFData; saved: string[] };

const { opened, samples, edits } = JSON.parse(readFileSync(FIXTURE, "utf8")) as {
  opened: { [format in KifuFormat]: Saved };
  samples: { [name: string]: Saved & { format: KifuFormat } };
  /** 編集した後の本文は KIF で書いてある（fixture の `_comment`） */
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
