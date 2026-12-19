import { describe, expect, it } from "vitest";
import { gameInfoOf } from "@/entities/kifu-headers/lib/gameInfo";

describe("gameInfoOf", () => {
  it("先手・後手・棋戦・対局日・戦型を欄から組む", () => {
    const info = gameInfoOf([
      ["開始日時", "2024/08/31 10:00:00"],
      ["棋戦", "王座戦"],
      ["先手", "甲"],
      ["後手", "乙"],
      ["戦型", "角換わり"],
      ["*将棋DB2の戦型", "腰掛け銀"],
      ["*肩書き", "先手 甲 八段"],
      ["持ち時間", "各5時間"],
    ]);
    expect(info).toEqual({
      sente: "甲",
      gote: "乙",
      event: "王座戦",
      date: "2024/08/31",
      openings: ["角換わり", "腰掛け銀"],
      timeLimit: "各5時間",
      site: null,
      tags: [],
    });
  });

  it("`tags` をカンマで割ってタグにする。空白と空のものは除く", () => {
    expect(gameInfoOf([["tags", "研究, 角換わり,,研究"]]).tags).toEqual(["研究", "角換わり"]);
    expect(gameInfoOf([["tags", ""]]).tags).toEqual([]);
  });

  it("駒落ちの下手・上手を先手・後手として読む", () => {
    const info = gameInfoOf([
      ["下手", "甲"],
      ["上手", "乙"],
    ]);
    expect([info.sente, info.gote]).toEqual(["甲", "乙"]);
  });

  it("日付は形を揃え、読めない日付は持たない", () => {
    expect(gameInfoOf([["開始日時", "2024-8-1"]]).date).toBe("2024/08/01");
    expect(gameInfoOf([["対局日", "2024年8月1日(木)"]]).date).toBe("2024/08/01");
    expect(gameInfoOf([["開始日時", "不明"]]).date).toBeNull();
  });

  it("空の欄は書いていないのと同じに扱う", () => {
    const info = gameInfoOf([
      ["先手", ""],
      ["*将棋DB2の戦型", ""],
    ]);
    expect(info.sente).toBeNull();
    expect(info.openings).toEqual([]);
  });
});
