import { describe, it, expect } from "vitest";

import { pickWarns } from "@/entities/search/lib/pickWarns";

type Warn = Parameters<typeof pickWarns>[0][number];

function place(n: number): Warn {
  return { kind: "place", path: `/w/${n}`, message: `場所 ${n}` };
}
function file(n: number): Warn {
  return { kind: "file", path: `/w/f${n}.kif`, message: `棋譜 ${n}` };
}

describe("pickWarns", () => {
  it("新しい順に出す", () => {
    const got = pickWarns([file(1), file(2), file(3)], 2);
    expect(got.map((w) => w.message)).toEqual(["棋譜 3", "棋譜 2"]);
  });

  it("場所の警告はファイルの警告に押し出されない", () => {
    const warns = [place(1), ...Array.from({ length: 20 }, (_, i) => file(i))];
    const got = pickWarns(warns, 5);
    expect(got[0]).toEqual(place(1));
    expect(got).toHaveLength(5);
  });

  it("場所を名指しできる警告を先に出す", () => {
    const unnamed: Warn = { kind: "place", path: "", message: "場所が分かりません" };
    const got = pickWarns([place(1), unnamed], 2);
    expect(got.map((w) => w.path)).toEqual(["/w/1", ""]);
  });

  it("場所の警告どうしも新しい順", () => {
    const got = pickWarns([place(1), file(0), place(2)], 2);
    expect(got.map((w) => w.message)).toEqual(["場所 2", "場所 1"]);
  });
});
