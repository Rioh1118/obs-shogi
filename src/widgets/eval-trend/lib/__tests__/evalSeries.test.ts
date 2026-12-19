import { describe, expect, test } from "vitest";
import { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";
import { parseKifuContentToJKF } from "@/entities/kifu/api/parse";
import { createKifuView } from "@/entities/game";
import {
  evalSeriesFromMainLine,
  formatEvalValue,
  plotValue,
  plyLabel,
} from "@/widgets/eval-trend/lib/evalSeries";

/** 本譜4手と投了。2手目に変化が1本。KIF の `**対局` はコメントの `*対局` になる */
const KIF = `手合割：平手
   1 ７六歩(77)
**対局 時間 00:01.0 深さ 20 評価値 34 読み筋 △３四歩(33)
   2 ３四歩(33)
**対局 評価値 -120
   3 ２六歩(27)
*ふつうのコメント
   4 ８四歩(83)
**対局 評価値 詰5
   5 投了

変化：2手
   2 ８四歩(83)
**対局 評価値 999
`;

/** 盤の再生器が持つのと同じ、正規化を通した棋譜 */
const mainLine = () =>
  createKifuView(new KifuPlayer(parseKifuContentToJKF(KIF, "kif")).kifu).mainLine();

describe("evalSeriesFromMainLine", () => {
  test("本譜の手のコメントの値を、指した側の線に載せる。変化の値は読まない", () => {
    const series = evalSeriesFromMainLine(mainLine());

    expect(series.points).toEqual([
      { ply: 1, side: "sente", value: { kind: "centipawn", value: 34 } },
      { ply: 2, side: "gote", value: { kind: "centipawn", value: -120 } },
      { ply: 4, side: "gote", value: { kind: "mate", mater: "sente", moves: 5 } },
    ]);
  });

  test("最後の手数は投了まで数え、手の名前を手数ごとに持つ", () => {
    const series = evalSeriesFromMainLine(mainLine());

    expect(series.lastPly).toBe(5);
    expect(series.moveTexts[1]).toBe("☗７六歩");
    expect(series.moveTexts[2]).toBe("☖３四歩");
    expect(series.moveTexts[5]).toBe("投了");
  });

  test("手の無い棋譜は点を持たず、最後の手数は 0", () => {
    const empty = new KifuPlayer(parseKifuContentToJKF("手合割：平手\n", "kif")).kifu;

    expect(evalSeriesFromMainLine(createKifuView(empty).mainLine())).toEqual({
      lastPly: 0,
      points: [],
      moveTexts: [""],
    });
  });
});

describe("plotValue", () => {
  test.each([
    [{ kind: "centipawn", value: 120 } as const, 120],
    [{ kind: "centipawn", value: 2001 } as const, 2000],
    [{ kind: "centipawn", value: -5000 } as const, -2000],
    [{ kind: "mate", mater: "sente", moves: 5 } as const, 2000],
    [{ kind: "mate", mater: "gote", moves: null } as const, -2000],
  ])("%j は縦軸の %d に描く", (value, expected) => {
    expect(plotValue(value)).toBe(expected);
  });
});

describe("formatEvalValue", () => {
  test.each([
    [{ kind: "centipawn", value: 34 } as const, "+34"],
    [{ kind: "centipawn", value: -120 } as const, "-120"],
    [{ kind: "centipawn", value: 0 } as const, "0"],
    [{ kind: "centipawn", value: 3000 } as const, "+3000"],
    [{ kind: "mate", mater: "sente", moves: 5 } as const, "詰5"],
    [{ kind: "mate", mater: "gote", moves: 5 } as const, "-詰5"],
    [{ kind: "mate", mater: "sente", moves: null } as const, "詰"],
    [{ kind: "mate", mater: "gote", moves: null } as const, "-詰"],
  ])("%j は丸めずに %s と出す", (value, expected) => {
    expect(formatEvalValue(value)).toBe(expected);
  });
});

describe("plyLabel", () => {
  test("手数・手の名前・値を1行にする", () => {
    expect(plyLabel(24, "☗２六歩", { kind: "centipawn", value: 41 })).toBe(
      "24手目 ☗２六歩 評価値 +41",
    );
  });

  test("値の無い手は「評価値なし」", () => {
    expect(plyLabel(3, "☗２六歩", null)).toBe("3手目 ☗２六歩 評価値なし");
  });

  test("0手目は「開始局面」だけ", () => {
    expect(plyLabel(0, "", { kind: "centipawn", value: 10 })).toBe("開始局面");
  });
});
