import { describe, expect, test } from "vitest";
import type { KifuCreationOptions } from "@/entities/kifu/model/kifu";
import { createInitialJKFData } from "@/entities/kifu/lib/createInitialJKFData";

const base: KifuCreationOptions = {
  fileName: "x",
  format: "kif",
  gameInfo: {},
  initialPosition: { preset: "HIRATE" },
};

describe("createInitialJKFData", () => {
  test("moves は開始局面のエントリ1つで始まる", () => {
    // moves[0] は指し手ではない。空にすると KifuPlayer が組めない
    expect(createInitialJKFData(base).moves).toEqual([{}]);
  });

  test("空の対局者名は header に載せない", () => {
    const jkf = createInitialJKFData({ ...base, gameInfo: { black: "", white: "後手" } });

    expect(jkf.header["先手"]).toBeUndefined();
    expect(jkf.header["後手"]).toBe("後手");
  });

  test("メモは開始局面のコメントに、改行ごとに1行ずつ書き、ヘッダには書かない", () => {
    const jkf = createInitialJKFData({ ...base, comment: "1行目\n2行目" });

    expect(jkf.moves).toEqual([{ comments: ["1行目", "2行目"] }]);
    expect(jkf.header).toEqual({});
  });

  test("末尾の改行は空の行にせず、CRLF も行に分ける", () => {
    expect(createInitialJKFData({ ...base, comment: "1行目\r\n2行目\n" }).moves).toEqual([
      { comments: ["1行目", "2行目"] },
    ]);
  });

  test("空白だけのメモは書かない", () => {
    expect(createInitialJKFData({ ...base, comment: " \n " }).moves).toEqual([{}]);
  });

  // data を載せるのは OTHER のときだけ。preset があるのに data も載せると
  // どちらが効くかが読み手に分からない
  test("data を載せるのは preset が OTHER のときだけ", () => {
    const board = [[{ color: 0, kind: "OU" }]];
    const other = createInitialJKFData({
      ...base,
      initialPosition: {
        preset: "OTHER",
        data: { board },
      } as KifuCreationOptions["initialPosition"],
    });
    const hirate = createInitialJKFData({
      ...base,
      initialPosition: {
        preset: "HIRATE",
        data: { board },
      } as KifuCreationOptions["initialPosition"],
    });

    expect(other.initial?.data).toBeDefined();
    expect(hirate.initial?.data).toBeUndefined();
  });
});
