import { describe, expect, test } from "vitest";
import {
  MAX_COPIES,
  recordFileName,
  recordFileNamePreview,
  playerName,
} from "@/features/game-record/lib/recordFileName";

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
      "年月日_時刻 vs YaneuraOu V9.00 対局用.csa",
    );
  });

  test("名前に使えない文字は、作る名前と同じく _ にする", () => {
    expect(recordFileNamePreview({ kind: "human", name: "a/b" }, ENGINE, "kif")).toBe(
      "年月日_時刻 a_b vs YaneuraOu V9.00 対局用.kif",
    );
  });
});

describe("名前が空の対局者", () => {
  test("空の名前は書かず、vs の左右で先後が分かるように残す。両方空なら名前の部分ごと書かない", () => {
    const empty = { kind: "human", name: "" } as const;
    expect(recordFileName(AT, empty, ENGINE, "kif", 1)).toBe(
      "20261209_153012 vs YaneuraOu V9.00 対局用.kif",
    );
    expect(recordFileName(AT, ENGINE, empty, "kif", 1)).toBe(
      "20261209_153012 YaneuraOu V9.00 対局用 vs.kif",
    );
    expect(recordFileName(AT, empty, empty, "kif", 2)).toBe("20261209_153012 (2).kif");
    expect(recordFileNamePreview(empty, empty, "csa")).toBe("年月日_時刻.csa");
  });
});

describe("長い対局者名", () => {
  const bytes = (text: string) => new TextEncoder().encode(text).length;
  const human = (name: string) => ({ kind: "human", name }) as const;

  test("番号が最大でも、名前全体を UTF-8 で255バイトに収める", () => {
    const name = recordFileName(
      AT,
      human("あ".repeat(116)),
      human("い".repeat(116)),
      "kif",
      MAX_COPIES,
    );
    expect(bytes(name)).toBeLessThanOrEqual(255);
    expect(name).toMatch(/^20261209_153012 あ+… vs い+… \(99\)\.kif$/);
  });

  test("保存の一時ファイル（名前.tmp）も255バイトに収める", () => {
    const name = recordFileName(
      AT,
      human("a".repeat(200)),
      human("b".repeat(200)),
      "kif",
      MAX_COPIES,
    );
    expect(bytes(`${name}.tmp`)).toBeLessThanOrEqual(255);
  });

  test("番号の有無で詰め方を変えない", () => {
    const black = human("あ".repeat(116));
    const white = human("い".repeat(116));
    const first = recordFileName(AT, black, white, "kif", 1);
    const second = recordFileName(AT, black, white, "kif", 2);
    expect(second).toBe(first.replace(/\.kif$/, " (2).kif"));
  });

  test("片方が短ければ、その名前は詰めず、余りをもう片方へ回す", () => {
    const name = recordFileName(AT, HUMAN, human("い".repeat(116)), "kif", 1);
    expect(name).toMatch(/^20261209_153012 あなた vs い+…\.kif$/);
    expect(bytes(name.replace(".kif", ` (${MAX_COPIES}).kif`))).toBeGreaterThan(250);
  });

  test("収まる名前は詰めない", () => {
    const name = recordFileName(AT, human("あ".repeat(37)), human("い".repeat(37)), "kif", 1);
    expect(name).toBe(`20261209_153012 ${"あ".repeat(37)} vs ${"い".repeat(37)}.kif`);
  });

  test("4バイトの字の途中で切らない", () => {
    const name = recordFileName(AT, human("😀".repeat(100)), human("😀".repeat(100)), "kif", 1);
    expect(name).not.toContain("\uFFFD");
    expect(
      Array.from(name).every((c) => c.codePointAt(0)! < 0xd800 || c.codePointAt(0)! > 0xdfff),
    ).toBe(true);
    expect(bytes(name)).toBeLessThanOrEqual(255);
  });

  test("見本の名前も、作る名前と同じく詰める", () => {
    const preview = recordFileNamePreview(human("あ".repeat(116)), human("い".repeat(116)), "kif");
    const made = recordFileName(AT, human("あ".repeat(116)), human("い".repeat(116)), "kif", 1);
    expect(preview.replace("年月日_時刻", "20261209_153012")).toBe(made);
  });
});

describe("playerName", () => {
  test("名前が空なら空のまま。前後の空白は落とす", () => {
    expect(playerName({ kind: "human", name: "  " })).toBe("");
    expect(playerName({ kind: "human", name: " 研究 " })).toBe("研究");
  });

  test("エンジンの対局者はそのまま", () => {
    expect(playerName({ ...ENGINE, name: "" })).toBe("");
  });
});
