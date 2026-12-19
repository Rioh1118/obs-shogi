import { describe, expect, test } from "vitest";
import { kifuOverview } from "@/entities/kifu/lib/kifuOverview";
import { readKifuHeaderFields } from "@/entities/kifu/lib/kifuHeaderFields";
import { readableMove } from "@/entities/kifu/lib/readableMove";
import {
  KifuParseError,
  parseKifuContentToJKF,
  parseKifuStringToJKF,
  readKifuText,
} from "@/entities/kifu/api/parse";

/** 同じ手順を CSA と KIF で書いたもの。4手目が「同銀」。 */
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
  const jkf = parseKifuContentToJKF(content, format);
  return jkf.moves.flatMap((mf) => (mf.move ? [readableMove(mf)] : []));
}

describe("parseKifuContentToJKF", () => {
  test("形式が違っても同じ手順は同じ表記になる", () => {
    // CSA には「同」の表記が無く、正規化を通さないと ☖２二銀 になる。
    expect(texts(CSA, "csa")).toEqual(texts(KIF, "kif"));
    expect(texts(CSA, "csa")[3]).toBe("☖同　銀");
  });

  test("盤上で再生できない手を含む棋譜も、手をそのまま読んで返す", () => {
    // 4手目は 4一の金を 2二 へ動かしていて届かない。読み手は手を盤で確認せずに読み、
    // 表記の欄（「同」）も行き先だけで書く。その手より先へ進めないのは再生器の側の話
    const broken = CSA.replace("-3122GI", "-4122KI");

    expect(parseKifuContentToJKF(broken, "csa").moves[4].move).toEqual({
      color: 1,
      from: { x: 4, y: 1 },
      to: { x: 2, y: 2 },
      piece: "KI",
      same: true,
      capture: "UM",
    });
  });

  test("空の棋譜は KifuParseError", () => {
    expect(() => parseKifuContentToJKF("   ", "kif")).toThrow();
  });

  test("手番・駒・行き先・消費時間の合計を省いた JKF も、書いた JKF と同じ手で開く", () => {
    // 前の読み手（tsshogi）はこれらを局面から決めて読んだ。手書きや他の道具の JKF にある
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

describe("parseKifuContentToJKF: 指し手を1つも読めない本文", () => {
  // 読み手が投げずに0手の棋譜を返しうる形。開くと、次の保存で元の本文が消える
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
    expect(() => parseKifuContentToJKF(text, format)).toThrow(KifuParseError);
  });

  test("断りは読めなかった最初の行を、ファイルの行番号で名指す", () => {
    const text = "\uFEFF\n手合割：平手\n\nhello world\nsecond";
    expect(() => parseKifuContentToJKF(text, "kif")).toThrow(/4行目「hello world」/);
  });

  test("長い行は断りに引くところで切る", () => {
    const text = "x".repeat(200);
    expect(() => parseKifuContentToJKF(text, "kif")).toThrow(new RegExp(`「${"x".repeat(40)}…」`));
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
    expect(parseKifuContentToJKF(text, format).moves).toHaveLength(1);
  });

  test("JKF は JSON として読めれば0手で開く", () => {
    const text = JSON.stringify({ header: {}, initial: { preset: "HIRATE" }, moves: [{}] });
    expect(parseKifuContentToJKF(text, "jkf").moves).toHaveLength(1);
  });

  test("指し手が1つでも読めれば、読めない行が残っていても断らない", () => {
    // 3手目から壊れた棋譜は2手として開く。断れるのは1手も読めなかったときだけ
    expect(parseKifuContentToJKF(`${KIF}hello`, "kif").moves.length).toBeGreaterThan(1);
  });
});

describe("parseKifuStringToJKF", () => {
  test("形式を判定しても表記は揃う", () => {
    const fromCsa = parseKifuStringToJKF(CSA);
    const fromKif = parseKifuStringToJKF(KIF);

    expect(fromCsa.detectedFormat).toBe("csa");
    expect(fromKif.detectedFormat).toBe("kif");
    expect(fromCsa.jkf.moves.flatMap((m) => (m.move ? [readableMove(m)] : []))).toEqual(
      fromKif.jkf.moves.flatMap((m) => (m.move ? [readableMove(m)] : [])),
    );
  });
});

/**
 * 棋譜テキストが**棋譜として使えるか**の判定。
 *
 * **投げなかったことを「読めた」と読まない。** 通すと、呼んだ側は中身の無い棋譜を
 * 「読めた」前提で扱う。この穴はパーサの性質なので、判定はここが1つ持つ。
 */
describe("判定した形式", () => {
  test.each([
    ["ki2", "▲７六歩    △３四歩"],
    ["kif", "手数----指手---------消費時間--\n   1 ７六歩(77)   ( 0:00/00:00:00)"],
    ["csa", "V2.2\nPI\n+\n+7776FU"],
    ["jkf", '{"header":{},"moves":[{}]}'],
  ])("%s を読むと形式を名乗る", (format, text) => {
    expect(parseKifuStringToJKF(text).detectedFormat).toBe(format);
  });
});

describe("readKifuText", () => {
  test("指し手が読めれば、判定した形式と手数と棋譜を返す", () => {
    const read = readKifuText(CSA);
    if (!read.readable) throw new Error("読めるはずの棋譜が読めなかった");

    expect(read.format).toBe("csa");
    expect(read.moves).toBe(4);
    // 呼ぶ側が対局者名や初期局面を出すのに要る
    expect(read.jkf.moves).toHaveLength(5);
  });

  test("棋譜でない文章は、投げないが読めていない", () => {
    // KIF / KI2 / CSA のインポータは指し手を1つも読めなくても Error を返さない
    expect(parseKifuStringToJKF("これは棋譜ではないただの文章です").jkf.moves).toHaveLength(1);

    const read = readKifuText("これは棋譜ではないただの文章です");

    expect(read.readable).toBe(false);
  });

  test("空のテキストも読めていない", () => {
    expect(readKifuText("   ").readable).toBe(false);
  });

  test("利用者に見せる一文と、開発者向けの手掛かりを分けて返す", () => {
    const read = readKifuText("{ これは JSON ではない");
    if (read.readable) throw new Error("読めないはずのテキストが読めた");

    // 見せる側は日本語の一文だけ。読み手が投げた英文は cause に置く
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
      const { jkf } = parseKifuStringToJKF(
        `手合割：${name}\n下手：甲\n上手：乙\n手数----指手---------消費時間--\n   1 ５二玉(51)\n`,
      );

      expect(kifuOverview(jkf).find((f) => f.label === "手合割")?.value).toBe(name);
      // 棋譜の情報のダイアログが、対局者の欄を「下手」「上手」と名乗る
      expect(readKifuHeaderFields(jkf).handicap).toBe(true);
    },
  );
});
