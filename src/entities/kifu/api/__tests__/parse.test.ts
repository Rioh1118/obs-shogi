import { describe, expect, test } from "vitest";
import { kifuOverview } from "@/entities/kifu/lib/kifuOverview";
import { readKifuHeaderFields } from "@/entities/kifu/lib/kifuHeaderFields";
import { readableMove } from "@/entities/kifu/lib/readableMove";
import {
  KifuParseError,
  parseKifu,
  detectAndParseKifu,
  readKifuText,
} from "@/entities/kifu/api/parse";

const CSA = `V2.2
P1-KY-KE-GI-KI-OU-KI-GI-KE-KY
P2 * -HI *  *  *  *  * -KA *
P3-FU-FU-FU-FU-FU-FU-FU-FU-FU
P4 *  *  *  *  *  *  *  *  *
P5 *  *  *  *  *  *  *  *  *
P6 *  *  *  *  *  *  *  *  *
P7+FU+FU+FU+FU+FU+FU+FU+FU+FU
P8 * +KA *  *  *  *  * +HI *
P9+KY+KE+GI+KI+OU+KI+GI+KE+KY
+
+7776FU
-3334FU
+8822UM
-3122GI
`;

const KIF = `手合割：平手
   1 ７六歩(77)
   2 ３四歩(33)
   3 ２二角成(88)
   4 同　銀(31)
`;

function texts(content: string, format: "kif" | "csa" | "jkf"): string[] {
  const jkf = parseKifu(content, format);
  return jkf.moves.flatMap((mf) => (mf.move ? [readableMove(mf)] : []));
}

describe("parseKifu", () => {
  test("形式が違っても同じ手順は同じ表記になる", () => {
    expect(texts(CSA, "csa")).toEqual(texts(KIF, "kif"));
    expect(texts(CSA, "csa")[3]).toBe("☖同　銀");
  });

  test("盤上で再生できない手を含む棋譜も、手をそのまま読んで返す", () => {
    const broken = CSA.replace("-3122GI", "-4122KI");

    expect(parseKifu(broken, "csa").moves[4].move).toEqual({
      color: 1,
      from: { x: 4, y: 1 },
      to: { x: 2, y: 2 },
      piece: "KI",
      same: true,
      capture: "UM",
    });
  });

  test("空の棋譜は KifuParseError", () => {
    expect(() => parseKifu("   ", "kif")).toThrow();
  });

  test("手番・駒・行き先・消費時間の合計を省いた JKF も、書いた JKF と同じ手で開く", () => {
    const at = (x: number, y: number) => ({ x, y });
    const minimal = {
      header: {},
      moves: [
        {},
        { move: { from: at(7, 7), to: at(7, 6) }, time: { now: { m: 0, s: 5 } } },
        { move: { from: at(3, 3), to: at(3, 4) } },
        { move: { from: at(8, 8), to: at(2, 2), promote: true } },
        { move: { from: at(3, 1), same: true } },
      ],
    };

    expect(texts(JSON.stringify(minimal), "jkf")).toEqual(texts(KIF, "kif"));
  });
});

describe("parseKifu: 指し手を1つも読めない本文", () => {
  test.each([
    ["kif", "hello world"],
    ["ki2", "hello world"],
    ["csa", "hello world"],
    ["kif", "手合割：平手\nhello"],
    ["kif", "手合割：平手\n手数----指手---------消費時間--\n   1 ７六歩(77"],
    ["ki2", "手合割：平手\n7六歩"],
    ["kif", "V2.2\nPI\n+\n+7776FU"],
    ["csa", "V2.2\nPI\n+\n7776FU"],
    [
      "kif",
      JSON.stringify({ header: { 先手: "A" }, initial: { preset: "HIRATE" }, moves: [{}, {}] }),
    ],
    ["kif", "https://example.com/kifu/1"],
  ] as const)("%s の %j は断る", (format, text) => {
    expect(() => parseKifu(text, format)).toThrow(KifuParseError);
  });

  test("断りは読めなかった最初の行を、ファイルの行番号で名指す", () => {
    const text = "\uFEFF\n手合割：平手\n\nhello world\nsecond";
    expect(() => parseKifu(text, "kif")).toThrow(/4行目「hello world」/);
  });

  test("長い行は断りに引くところで切る", () => {
    const text = "x".repeat(200);
    expect(() => parseKifu(text, "kif")).toThrow(new RegExp(`「${"x".repeat(40)}…」`));
  });

  test.each([
    [
      "kif",
      "先手：山田\n後手：佐藤\n手合割：平手\n手数----指手---------消費時間--\n*この局面から考える",
    ],
    ["kif", "# ---- Kifu for Windows ----\n手合割：平手\r\n手数----指手---------消費時間--  \r\n"],
    ["ki2", "手合割：香落ち\n&しおり"],
    ["csa", "V2.2\n'研究用\nN+山田\n$EVENT:研究会\nPI\n+\n'*最初の局面へのメモ"],
  ] as const)("%s のヘッダ・初期局面・コメントだけの %j は0手で開く", (format, text) => {
    expect(parseKifu(text, format).moves).toHaveLength(1);
  });

  test("JKF は JSON として読めれば0手で開く", () => {
    const text = JSON.stringify({ header: {}, initial: { preset: "HIRATE" }, moves: [{}] });
    expect(parseKifu(text, "jkf").moves).toHaveLength(1);
  });

  test("指し手が1つでも読めれば、読めない行が残っていても断らない", () => {
    expect(parseKifu(`${KIF}hello`, "kif").moves.length).toBeGreaterThan(1);
  });
});

describe("parseKifu: 読み取った棋譜から除く手", () => {
  const withSpecial = (special: string) =>
    JSON.stringify({
      header: {},
      moves: [
        {},
        {
          move: { from: { x: 7, y: 7 }, to: { x: 7, y: 6 } },
          forks: [[{ move: { from: { x: 2, y: 7 }, to: { x: 2, y: 6 } } }, { special }]],
        },
        { special },
      ],
    });

  test("表示しない特殊な手は、本譜からも変化からも除く", () => {
    const { moves } = parseKifu(withSpecial("NOPE"), "jkf");
    expect(moves).toHaveLength(2);
    expect(moves[1].forks?.map((fork) => fork.length)).toEqual([1]);
  });

  test("表示する特殊な手は、本譜にも変化にも残す", () => {
    const { moves } = parseKifu(withSpecial("TORYO"), "jkf");
    expect(moves[2].special).toBe("TORYO");
    expect(moves[1].forks?.map((fork) => fork.length)).toEqual([2]);
  });

  test("表示しない特殊な手だけの変化は、変化ごと除く", () => {
    const only = JSON.stringify({
      header: {},
      moves: [
        {},
        {
          move: { from: { x: 7, y: 7 }, to: { x: 7, y: 6 } },
          forks: [[{ special: "NOPE" }]],
        },
      ],
    });
    expect(parseKifu(only, "jkf").moves[1].forks ?? []).toEqual([]);
  });
});

describe("parseKifu: BOM がある、指し手のない棋譜", () => {
  test.each([
    ["kif", "\uFEFF手合割：平手\n"],
    ["csa", "\uFEFFV2.2\nPI\n+\n"],
  ] as const)("%s は、0手の棋譜として開く", (format, text) => {
    expect(parseKifu(text, format).moves).toHaveLength(1);
  });
});

describe("detectAndParseKifu", () => {
  test("形式を判定しても表記は揃う", () => {
    const fromCsa = detectAndParseKifu(CSA);
    const fromKif = detectAndParseKifu(KIF);

    expect(fromCsa.detectedFormat).toBe("csa");
    expect(fromKif.detectedFormat).toBe("kif");
    expect(fromCsa.jkf.moves.flatMap((m) => (m.move ? [readableMove(m)] : []))).toEqual(
      fromKif.jkf.moves.flatMap((m) => (m.move ? [readableMove(m)] : [])),
    );
  });
});

describe("判定した形式", () => {
  test.each([
    ["ki2", "▲７六歩    △３四歩"],
    ["kif", "手数----指手---------消費時間--\n   1 ７六歩(77)   ( 0:00/00:00:00)"],
    ["csa", "V2.2\nPI\n+\n+7776FU"],
    ["jkf", '{"header":{},"moves":[{}]}'],
  ])("%s を読むと形式を名乗る", (format, text) => {
    expect(detectAndParseKifu(text).detectedFormat).toBe(format);
  });
});

describe("readKifuText", () => {
  test("指し手が読めれば、判定した形式と手数と棋譜を返す", () => {
    const read = readKifuText(CSA);
    if (!read.readable) throw new Error("読めるはずの棋譜が読めなかった");

    expect(read.format).toBe("csa");
    expect(read.moves).toBe(4);
    expect(read.jkf.moves).toHaveLength(5);
  });

  test("棋譜でない文章は、投げないが読めていない", () => {
    expect(detectAndParseKifu("これは棋譜ではないただの文章です").jkf.moves).toHaveLength(1);

    const read = readKifuText("これは棋譜ではないただの文章です");

    expect(read.readable).toBe(false);
  });

  test("空のテキストも読めていない", () => {
    expect(readKifuText("   ").readable).toBe(false);
  });

  test("利用者に見せる一文と、開発者向けの手掛かりを分けて返す", () => {
    const read = readKifuText("{ これは JSON ではない");
    if (read.readable) throw new Error("読めないはずのテキストが読めた");

    expect(read.message).toBe("JKF(JSON)を読み込めませんでした。");
    expect(read.message).not.toContain("Error");
    expect(read.cause).toBeTruthy();
  });

  test("その場で何をすればよいかは含めない。入口ごとに違う", () => {
    const read = readKifuText("これは棋譜ではないただの文章です");
    if (read.readable) throw new Error("読めないはずのテキストが読めた");

    expect(read.message).not.toContain("貼り");
  });
});

describe("駒落ちの KIF を開く", () => {
  test.each(["三枚落ち", "五枚落ち", "左五枚落ち"])(
    "%s は手合割の名前で名乗り、駒落ちとして扱う",
    (name) => {
      const { jkf } = detectAndParseKifu(
        `手合割：${name}\n下手：甲\n上手：乙\n手数----指手---------消費時間--\n   1 ５二玉(51)\n`,
      );

      expect(kifuOverview(jkf).find((f) => f.label === "手合割")?.value).toBe(name);
      expect(readKifuHeaderFields(jkf).handicap).toBe(true);
    },
  );
});
