import { describe, expect, test } from "vitest";
import { positionIssueOf } from "@/features/trial-board/lib/positionIssue";

const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
/** 先手の８七の歩を７五へ動かし、７筋に2枚（二歩） */
const NIFU = "lnsgkgsnl/1r5b1/ppppppppp/9/2P6/9/P1PPPPPPP/1B5R1/LNSGKGSNL b - 1";

describe("positionIssueOf（trial-board.md の「失敗の見せ方」、AC-T9）", () => {
  test("規則に反していなければ null", () => {
    expect(positionIssueOf(HIRATE)).toBeNull();
  });

  test("二歩なら、局面を組むタブと同じ断りの1行目", () => {
    expect(positionIssueOf(NIFU)).toMatch(/二歩/);
  });

  test("読めない SFEN は断らない（局面を出せないので、エンジンに送る局面も無い）", () => {
    expect(positionIssueOf("not a sfen")).toBeNull();
  });
});
