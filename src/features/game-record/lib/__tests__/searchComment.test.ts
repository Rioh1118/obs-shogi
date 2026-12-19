import { describe, expect, test } from "vitest";
import type { AnalysisCandidate } from "@/entities/engine";
import {
  isSearchCommentLine,
  searchCommentLine,
  searchCommentValue,
} from "@/features/game-record/lib/searchComment";

/** 平手の初期局面。先手番 */
const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
/** ▲2六歩 △8四歩 ▲2五歩 △8五歩 ▲2四歩 の後。後手番 */
const AFTER_P24 = "lnsgkgsnl/1r5b1/p1ppppppp/7P1/1p7/9/PPPPPPP1P/1B5R1/LNSGKGSNL w - 6";

function candidate(fields: Partial<AnalysisCandidate>): AnalysisCandidate {
  return { rank: 1, pv_line: [], ...fields };
}

describe("searchCommentLine", () => {
  test("全部の欄を ShogiGUI の並びで書く。読み筋の先頭が指した手なら外す", () => {
    const line = searchCommentLine(
      HIRATE,
      "2g2f",
      candidate({
        time_ms: 12_345,
        depth: 24,
        nodes: 9_123_456,
        evaluation: { value: 41, kind: "Centipawn" },
        pv_line: ["2g2f", "8c8d", "2f2e"],
      }),
    );

    expect(line).toBe(
      "*対局 時間 00:12.3 深さ 24 ノード数 9123456 評価値 41 読み筋 △８四歩(83) ▲２五歩(26)",
    );
  });

  test("後手が指した手の評価値は、先手から見た値に直す", () => {
    const line = searchCommentLine(
      AFTER_P24,
      "2c2d",
      candidate({ evaluation: { value: 120, kind: "Centipawn" } }),
    );

    expect(line).toBe("*対局 評価値 -120");
  });

  test("読み筋の手が前の手と同じ升なら「同」で書く", () => {
    const line = searchCommentLine(AFTER_P24, "2c2d", candidate({ pv_line: ["2c2d", "2h2d"] }));

    expect(line).toBe("*対局 読み筋 ▲同　飛(28)");
  });

  test("読み筋の中で前の手と同じ升へ行く手も「同」で書く", () => {
    const line = searchCommentLine(AFTER_P24, "8b8c", candidate({ pv_line: ["2c2d", "2h2d"] }));

    expect(line).toBe("*対局 読み筋 △２四歩(23) ▲同　飛(28)");
  });

  test("読み筋の先頭が指した手と違えば、指す前の局面から書く", () => {
    const line = searchCommentLine(HIRATE, "2g2f", candidate({ pv_line: ["7g7f", "3c3d"] }));

    expect(line).toBe("*対局 読み筋 ▲７六歩(77) △３四歩(33)");
  });

  test("指せない手に当たったら、その手の前で切る", () => {
    const line = searchCommentLine(
      HIRATE,
      "2g2f",
      candidate({ pv_line: ["2g2f", "8c8d", "5a5a"] }),
    );

    expect(line).toBe("*対局 読み筋 △８四歩(83)");
  });

  test.each([
    ["先手が指して詰ます", HIRATE, "2g2f", { MateInMoves: 7 }, "詰7"],
    ["先手が指して詰まされる", HIRATE, "2g2f", { MateInMoves: -6 }, "-詰6"],
    ["後手が指して詰ます", AFTER_P24, "2c2d", { MateInMoves: 7 }, "-詰7"],
    ["手数の分からない詰み（指した側が詰ます）", HIRATE, "2g2f", { MateUnknown: true }, "詰"],
    ["手数の分からない詰み（指した側が詰まされる）", HIRATE, "2g2f", { MateUnknown: false }, "-詰"],
    ["後手が手数の分からない詰みで詰ます", AFTER_P24, "2c2d", { MateUnknown: true }, "-詰"],
  ] as const)("詰み: %s", (_, sfen, usi, kind, text) => {
    const line = searchCommentLine(sfen, usi, candidate({ evaluation: { value: 0, kind } }));

    expect(line).toBe(`*対局 評価値 ${text}`);
  });

  test("時間は1分を超えても mm:ss.d で書く", () => {
    const line = searchCommentLine(HIRATE, "2g2f", candidate({ time_ms: 61_050 }));

    expect(line).toBe("*対局 時間 01:01.0");
  });

  test("書ける欄が1つも無ければ書かない", () => {
    expect(searchCommentLine(HIRATE, "2g2f", candidate({ pv_line: ["2g2f"] }))).toBeNull();
  });
});

describe("isSearchCommentLine", () => {
  test("書き手の行の頭で始まる行だけを当てる", () => {
    expect(isSearchCommentLine("*対局 評価値 41")).toBe(true);
    expect(isSearchCommentLine("対局 評価値 41")).toBe(false);
    expect(isSearchCommentLine("*検討 評価値 41")).toBe(false);
  });
});

describe("searchCommentValue", () => {
  test("ShogiGUI の行の整数を、先手から見た値のまま読む", () => {
    expect(
      searchCommentValue(["*対局 時間 00:01.2 深さ 20 ノード数 123 評価値 34 読み筋 ▲７六歩(77)"]),
    ).toEqual({ kind: "centipawn", value: 34 });
    expect(searchCommentValue(["*対局 評価値 -120"])).toEqual({ kind: "centipawn", value: -120 });
  });

  test.each([
    ["詰5", { kind: "mate", mater: "sente", moves: 5 }],
    ["-詰5", { kind: "mate", mater: "gote", moves: 5 }],
    ["詰", { kind: "mate", mater: "sente", moves: null }],
    ["-詰", { kind: "mate", mater: "gote", moves: null }],
  ])("詰みの形 %s を読む", (token, expected) => {
    expect(searchCommentValue([`*対局 評価値 ${token}`])).toEqual(expected);
  });

  test.each(["+34", "34.5", "詰み", "-詰5手", "M5", ""])(
    "整数でも詰みの形でもない値 %j は読まない",
    (token) => {
      expect(searchCommentValue([`*対局 評価値 ${token}`])).toBeNull();
    },
  );

  test("読み筋の行でない行と、評価値の無い読み筋の行は飛ばし、最初に評価値を持つ行を読む", () => {
    expect(
      searchCommentValue(["評価値 999", "*対局 深さ 20", "*対局 評価値 7", "*対局 評価値 8"]),
    ).toEqual({ kind: "centipawn", value: 7 });
  });

  test("最初の行の値が読めなければ、後の行を見ない", () => {
    expect(searchCommentValue(["*対局 評価値 xx", "*対局 評価値 8"])).toBeNull();
  });

  test("「評価値」が別の語の一部なら読まない", () => {
    expect(searchCommentValue(["*対局 前評価値 8"])).toBeNull();
  });

  test("書き手が書いた行を、書いた値のまま読み戻す", () => {
    const written = searchCommentLine(
      AFTER_P24,
      "2c2d",
      candidate({ evaluation: { value: 3, kind: { MateInMoves: 3 } } }),
    );
    expect(written).not.toBeNull();
    expect(searchCommentValue([written ?? ""])).toEqual({ kind: "mate", mater: "gote", moves: 3 });
  });
});
