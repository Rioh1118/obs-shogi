import { describe, expect, test } from "vitest";
import { buildPreviewDataFromSfen } from "@/entities/position/lib/buildPreviewDataFromSfen";

/** 持ち駒の並びは `shogi.js` が持っている順のままで、種類の順へ揃えるのは `HandRow` の仕事 */

const SFEN_WITH_HANDS = "4k4/9/9/9/9/9/9/9/4K4 w 2Pr 7";

describe("buildPreviewDataFromSfen", () => {
  test("手番と持ち駒を読み、手数は0で固定の nodeId を付ける", () => {
    const preview = buildPreviewDataFromSfen(SFEN_WITH_HANDS);

    expect(preview?.nodeId).toBe("sfen-preview");
    expect(preview?.tesuu).toBe(0);
    expect(preview?.turn).toBe(1);
    expect(preview?.hands).toEqual({ 0: ["FU", "FU"], 1: ["HI"] });
  });
});
