import { describe, expect, test } from "vitest";
import { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";
import { parseKifuContentToJKF } from "@/entities/kifu/api/parse";
import { MAIN_LINE, branchIndexFromForkIndex } from "@/entities/kifu/model/branch";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { asBranchPlan } from "@/entities/kifu/model/cursor";
import { createKifuView } from "@/entities/game/lib/kifuView";

/** 本譜は角を交換して投了。2手目に変化が1本 */
const KIF = `手合割：平手
   1 ７六歩(77)
*初手
   2 ３四歩(33)
   3 ２二角成(88)
   4 同　銀(31)
   5 投了

変化：2手
   2 ８四歩(83)
`;

/** 盤の再生器が持つのと同じ、正規化を通した棋譜 */
const kifu = (): JKFData => new KifuPlayer(parseKifuContentToJKF(KIF, "kif")).kifu;

describe("mainLine", () => {
  test("本譜の手ごとに名前・指した側・コメントを返し、変化は読まない", () => {
    const line = createKifuView(kifu()).mainLine();

    expect(line.map((m) => m.text)).toEqual([
      "",
      "☗７六歩",
      "☖３四歩",
      "☗２二角成",
      "☖同　銀",
      "投了",
    ]);
    expect(line.map((m) => m.side)).toEqual([null, "sente", "gote", "sente", "gote", null]);
    expect(line[1].comments).toEqual(["初手"]);
  });
});

describe("streamRows", () => {
  test("計画が無ければ本譜を開始局面から並べる", () => {
    const rows = createKifuView(kifu()).streamRows(asBranchPlan([]));

    expect(rows.map((r) => r.te)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(rows[2].forkTexts).toEqual(["☖８四歩"]);
  });

  test("隠すコメントの行は数えない", () => {
    const rows = createKifuView(kifu()).streamRows(asBranchPlan([]), (line) => line === "初手");

    expect(rows[1].commentCount).toBe(0);
  });
});

describe("movesToDelete", () => {
  test("変化を消すと、その変化の手数を返す", () => {
    const view = createKifuView(kifu());

    expect(
      view.movesToDelete({ te: 2, forkPointers: [], target: branchIndexFromForkIndex(0) }),
    ).toBe(1);
    expect(view.movesToDelete({ te: 4, forkPointers: [], target: MAIN_LINE })).toBe(2);
  });

  test("数えても棋譜を書き換えない", () => {
    const jkf = kifu();
    const before = structuredClone(jkf);

    createKifuView(jkf).movesToDelete({ te: 4, forkPointers: [], target: MAIN_LINE });
    createKifuView(jkf).streamRows(asBranchPlan([]));

    expect(jkf).toEqual(before);
  });
});

describe("ヘッダから読む値", () => {
  const withHeader: JKFData = {
    header: { 先手: "先手の人", 後手: "後手の人", 棋戦: "竜王戦" },
    moves: [{}],
  };

  test("対局者名と、ダイアログに詰める欄の値を、渡した棋譜のヘッダから読む", () => {
    const view = createKifuView(withHeader);

    expect(view.playerNames()).toEqual({ sente: "先手の人", gote: "後手の人" });
    expect(view.headerForm().values).toMatchObject({
      sente: "先手の人",
      gote: "後手の人",
      event: "竜王戦",
    });
  });
});
