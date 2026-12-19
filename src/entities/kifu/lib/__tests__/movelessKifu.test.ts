import { describe, expect, test } from "vitest";
import { firstLineOutsideMovelessKifu } from "@/entities/kifu/lib/movelessKifu";

describe("firstLineOutsideMovelessKifu", () => {
  test("KIF のヘッダ・盤面・手番・指し手の見出し・コメント・しおりは許す", () => {
    const text = [
      "# ---- 棋譜ファイル ----",
      "先手：山田",
      "手合割：その他",
      "後手の持駒：なし",
      "  ９ ８ ７ ６ ５ ４ ３ ２ １",
      "+---------------------------+",
      "| ・ ・ ・ ・ ・ ・ ・ ・v玉|一",
      "+---------------------------+",
      "先手の持駒：歩　",
      "後手番",
      "手数----指手---------消費時間--",
      "*最初の局面へのメモ",
      "&しおり",
    ].join("\n");
    expect(firstLineOutsideMovelessKifu(text, "kif")).toBeNull();
    expect(firstLineOutsideMovelessKifu(text, "ki2")).toBeNull();
  });

  test("KIF のヘッダは tsshogi と同じく半角のコロンでも区切れ、局面図の手数の行も許す", () => {
    const text = ["先手:山田", "手合割:香落ち", "手数＝0    まで"].join("\n");
    expect(firstLineOutsideMovelessKifu(text, "kif")).toBeNull();
  });

  test("区切りの前に空白があるものはヘッダと見ない", () => {
    expect(firstLineOutsideMovelessKifu("hello world: 1", "kif")?.lineNumber).toBe(1);
  });

  // tsshogi は決まった行の型に当たらない行を、最後に `語:` のヘッダとして拾う。拾われたことは棋譜の証拠にならない
  test.each([
    '{"header":{},"moves":[{}]}',
    "https://example.com/kifu/1",
    "C:\\kifu\\a.kif",
    "1:７六歩",
  ])("半角のコロンは、キーに ASCII を含む %j をヘッダと見ない", (line) => {
    expect(firstLineOutsideMovelessKifu(line, "kif")?.lineNumber).toBe(1);
  });

  test("CSA のコメント・版・対局者・情報・初期局面・手番は許す", () => {
    const text = ["'研究", "V2.2", "N+山田", "N-佐藤", "$EVENT:研究会", "PI", "P+00FU", "-"].join(
      "\n",
    );
    expect(firstLineOutsideMovelessKifu(text, "csa")).toBeNull();
  });

  test("指し手の行を最初の行として返す", () => {
    expect(firstLineOutsideMovelessKifu("手合割：平手\n   1 ７六歩(77)", "kif")).toEqual({
      lineNumber: 2,
      text: "   1 ７六歩(77)",
    });
    expect(firstLineOutsideMovelessKifu("V2.2\nPI\n+\n+7776FU", "csa")).toEqual({
      lineNumber: 4,
      text: "+7776FU",
    });
  });

  test("空の行を数えに入れ、CRLF の改行で行がずれない", () => {
    expect(firstLineOutsideMovelessKifu("\r\n手合割：平手\r\n\r\nhello  \r\n", "kif")).toEqual({
      lineNumber: 4,
      text: "hello",
    });
  });

  test("別の形式の行は許さない", () => {
    expect(firstLineOutsideMovelessKifu("V2.2\nPI\n+", "kif")?.lineNumber).toBe(1);
    expect(firstLineOutsideMovelessKifu("手合割：平手", "csa")?.lineNumber).toBe(1);
  });

  test("JKF は行で見ない", () => {
    expect(firstLineOutsideMovelessKifu("hello world", "jkf")).toBeNull();
  });
});
