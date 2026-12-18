import { describe, expect, test } from "vitest";
import { passTurnRefusal } from "../passTurnRefusal";

const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
/** 先手の玉に後手の飛車が王手をかけていて、先手の手番 */
const CHECKED = "4k4/9/9/9/4r4/9/9/9/4K4 b - 1";

describe("「手番を渡す」を押せるか（AC-T5）", () => {
  test("局面があり、対局しておらず、王手でなければ押せる", () => {
    expect(passTurnRefusal(HIRATE, false)).toBeNull();
  });

  test("局面が無ければ押せない", () => {
    expect(passTurnRefusal(null, false)).toBe("noPosition");
  });

  test("手番の側の玉に王手がかかっていれば押せない", () => {
    expect(passTurnRefusal(CHECKED, false)).toBe("inCheck");
  });

  test("対局を始めている間と対局中は、王手かどうかに関わらず対局を理由にする", () => {
    expect(passTurnRefusal(HIRATE, true)).toBe("inGame");
    expect(passTurnRefusal(CHECKED, true)).toBe("inGame");
  });
});
