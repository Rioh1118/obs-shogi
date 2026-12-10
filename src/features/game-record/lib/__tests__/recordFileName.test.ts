import { describe, expect, test } from "vitest";
import { recordFileName, recordFileNamePreview, seatName } from "../recordFileName";

/** 仕様 `docs/spec/features/game-play.md` の「名前と置き場」と AC-P15 */

const HUMAN = { kind: "human", name: "あなた" } as const;
const ENGINE = { kind: "engine", name: "YaneuraOu V9.00 対局用", enginePath: "/e/engine" } as const;
const AT = new Date(2026, 11, 9, 15, 30, 12);

describe("recordFileName", () => {
  test("年月日_時刻 先手名 vs 後手名.形式 の形にする", () => {
    expect(recordFileName(AT, HUMAN, ENGINE, "kif", 1)).toBe(
      "20261209_153012 あなた vs YaneuraOu V9.00 対局用.kif",
    );
  });

  test("1桁の月・日・時刻は0で埋める", () => {
    const at = new Date(2027, 0, 2, 3, 4, 5);
    expect(recordFileName(at, HUMAN, ENGINE, "csa", 1)).toMatch(/^20270102_030405 /);
  });

  test("2つ目からは拡張子の前に番号を足す", () => {
    expect(recordFileName(AT, HUMAN, ENGINE, "kif", 2)).toBe(
      "20261209_153012 あなた vs YaneuraOu V9.00 対局用 (2).kif",
    );
  });

  test("名前に使えない文字と制御文字は _ にする", () => {
    const odd = { kind: "human", name: 'a/b\\c:d*e?f"g<h>i|j\tk\u007fl\u0085m' } as const;
    expect(recordFileName(AT, odd, ENGINE, "kif", 1)).toBe(
      "20261209_153012 a_b_c_d_e_f_g_h_i_j_k_l_m vs YaneuraOu V9.00 対局用.kif",
    );
  });
});

describe("recordFileNamePreview", () => {
  test("時刻の所を 年月日_時刻 の字のまま出し、対局者名と形式は実際の値を出す（AC-P13）", () => {
    expect(recordFileNamePreview({ kind: "human", name: "" }, ENGINE, "csa")).toBe(
      "年月日_時刻 人 vs YaneuraOu V9.00 対局用.csa",
    );
  });

  test("名前に使えない文字は、作る名前と同じく _ にする", () => {
    expect(recordFileNamePreview({ kind: "human", name: "a/b" }, ENGINE, "kif")).toBe(
      "年月日_時刻 a_b vs YaneuraOu V9.00 対局用.kif",
    );
  });
});

describe("seatName", () => {
  test("人の席で名前が空なら「人」", () => {
    expect(seatName({ kind: "human", name: "  " })).toBe("人");
  });

  test("エンジンの席はそのまま", () => {
    expect(seatName({ ...ENGINE, name: "" })).toBe("");
  });
});
