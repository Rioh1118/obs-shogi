import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { readKifuHeaderFields } from "@/entities/kifu/lib/kifuHeaderFields";
import { parseKifuContentToJKF } from "@/entities/kifu/api/parse";

const FIXTURE = resolve(
  __dirname,
  "../../../../../src-tauri/tests/fixtures/kifu_tags_round_trip.json",
);

const { jkf, tags, files } = JSON.parse(readFileSync(FIXTURE, "utf8")) as {
  jkf: JKFData;
  tags: string[];
  files: { kif: string[]; ki2: string[] };
};

test.each([
  ["kif", files.kif.join("\n")],
  ["ki2", files.ki2.join("\n")],
  ["jkf", JSON.stringify(jkf)],
] as const)("%s で保存した棋譜を開くと、同じタグが出る", (format, text) => {
  const read = parseKifuContentToJKF(`${text}\n`, format);

  expect(read.header?.tags).toBe(jkf.header?.tags);
  expect(readKifuHeaderFields(read).tags).toEqual(tags);
});
