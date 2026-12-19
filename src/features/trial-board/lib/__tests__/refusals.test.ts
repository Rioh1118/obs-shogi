import { describe, expect, test } from "vitest";
import { passTurnRefusal, trialEntryRefusal } from "@/features/trial-board/lib/refusals";

const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
/** 先手の玉に後手の飛車が王手をかけていて、先手の手番 */
const CHECKED = "4k4/9/9/9/4r4/9/9/9/4K4 b - 1";

describe("検討盤に入れるか（AC-T1・AC-T5）", () => {
  test("局面があり、対局していなければ入れる。王手がかかっていても入れる", () => {
    expect(trialEntryRefusal(HIRATE, false)).toBeNull();
    expect(trialEntryRefusal(CHECKED, false)).toBeNull();
  });

  test("局面が無ければ入れない", () => {
    expect(trialEntryRefusal(null, false)).toBe("noPosition");
  });

  test("対局を始めている間と対局中は入れない", () => {
    expect(trialEntryRefusal(HIRATE, true)).toBe("inGame");
  });
});

describe("「手番を渡す」を押せるか（AC-T1・AC-T5）", () => {
  test("検討盤にいて、王手でなければ押せる", () => {
    expect(passTurnRefusal(HIRATE, true)).toBeNull();
  });

  test("棋譜盤では押せない", () => {
    expect(passTurnRefusal(HIRATE, false)).toBe("notInTrial");
    expect(passTurnRefusal(null, false)).toBe("notInTrial");
  });

  test("手番の側の玉に王手がかかっていれば押せない", () => {
    expect(passTurnRefusal(CHECKED, true)).toBe("inCheck");
  });
});
