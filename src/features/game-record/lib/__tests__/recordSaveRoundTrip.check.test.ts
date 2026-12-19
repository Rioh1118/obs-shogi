import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import type { JKFData } from "@/entities/kifu/model/jkf";
import {
  appendDecidedMove,
  openRecordBook,
  recordJkf,
} from "@/features/game-record/lib/recordBook";

/**
 * 対局の記録に手を足したとき、保存へ渡す棋譜を固定する。
 *
 * 記録の書き手は盤の編集を通らず、自分の棋譜を直に書き換える。盤の編集と同じ fixture
 * （`editSaveRoundTrip.check.test.tsx`）に並べ、Rust の `saved_files_match_the_shared_round_trip` が
 * KIF の本文（`saved`）を書くことを見る。
 */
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
