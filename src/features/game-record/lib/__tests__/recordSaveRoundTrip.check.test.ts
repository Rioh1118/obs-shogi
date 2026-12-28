import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import type { JKFData } from "@/entities/kifu/model/jkf";
import {
  appendDecidedMove,
  openRecordBook,
  recordJkf,
} from "@/features/game-record/lib/recordBook";

const FIXTURE = resolve(
  __dirname,
  "../../../../../src-tauri/tests/fixtures/kifu_save_round_trip.json",
);

const { opened, edits } = JSON.parse(readFileSync(FIXTURE, "utf8")) as {
  opened: { kif: { jkf: JKFData } };
  edits: Record<string, { jkf: JKFData }>;
};

test("本譜の最後に、消費時間つきの1手を足す", () => {
  const book = openRecordBook(opened.kif.jkf);

  expect(appendDecidedMove(book, { usiMove: "2f2e", elapsedMs: 3500, search: null })).toBe(true);
  expect(recordJkf(book)).toEqual(edits["対局の記録に1手足す"].jkf);
});
