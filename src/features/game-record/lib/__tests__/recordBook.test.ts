import { describe, expect, test } from "vitest";
import {
  appendRecordEnding,
  openRecordBook,
  recordJkf,
} from "@/features/game-record/lib/recordBook";

describe("appendRecordEnding", () => {
  test("コメントで書く終局は、最後の手に既にあるコメントの後ろへ足す", () => {
    const book = openRecordBook({ header: {}, moves: [{ comments: ["読み筋"] }] });

    appendRecordEnding(book, { comment: "対局の結果: トライ。先手の勝ち" });

    expect(recordJkf(book).moves).toEqual([
      { comments: ["読み筋", "対局の結果: トライ。先手の勝ち"] },
    ]);
  });
});
