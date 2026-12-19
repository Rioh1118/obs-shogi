import { describe, expect, test } from "vitest";
import { formatMoveSequence } from "@/shared/lib/shogi/moveText";

const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

describe("formatMoveSequence", () => {
  test("手番の記号を付け、前の手と同じ升へ行く手は「同」で書く", () => {
    expect(formatMoveSequence(HIRATE, ["7g7f", "3c3d", "8h2b+", "3a2b"])).toEqual([
      { move: "☗７六歩", isBlack: true },
      { move: "☖３四歩", isBlack: false },
      { move: "☗２二角成", isBlack: true },
      { move: "☖同　銀", isBlack: false },
    ]);
  });

  test("読めない手があれば、その手の前までを返す", () => {
    expect(formatMoveSequence(HIRATE, ["7g7f", "7g7f", "3c3d"]).map((m) => m.move)).toEqual([
      "☗７六歩",
    ]);
  });

  test("局面が無いか読めなければ空", () => {
    expect(formatMoveSequence(null, ["7g7f"])).toEqual([]);
    expect(formatMoveSequence("not a sfen", ["7g7f"])).toEqual([]);
  });
});
