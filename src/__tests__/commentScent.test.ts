import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, SRC, rustRoots, sourceFiles } from "@/__tests__/walk";

const BASELINE = { suppression: 8, keepWord: 0 };

const MIN_FILES = 300;

const SUPPRESSION =
  /eslint-disable|@ts-ignore|@ts-expect-error|@ts-nocheck|^\s*#!?\[(?:allow|expect)\(|^\s*#!?\[cfg_attr\(.*\b(?:allow|expect)\(/;
const KEEP_WORD =
  /(?:消さ|削除し|変え|触ら|外さ|動かさ)ない(?:こと|で)|(?:消し|削除し|変え|触っ|外し|動かし)てはいけない|\bIMPORTANT\b|do not (?:remove|change|touch)/i;

type Line = { text: string; comment: string; doc: boolean };

/**
 * 行ごとに、コメントの部分と、それが doc か（`///` `//!` `/**`）を返す。
 * 文字列の中の `//` は見分けない。
 */
function commentLines(source: string): Line[] {
  let block: { doc: boolean } | null = null;
  return source.split("\n").map((text) => {
    if (block) {
      const doc = block.doc;
      if (text.includes("*/")) block = null;
      return { text, comment: text, doc };
    }
    const slash = text.indexOf("//");
    const open = text.indexOf("/*");
    if (slash >= 0 && (open < 0 || slash < open)) {
      const comment = text.slice(slash);
      return { text, comment, doc: /^\/\/[/!]/.test(comment) };
    }
    if (open >= 0) {
      const comment = text.slice(open);
      const doc = comment.startsWith("/**");
      if (!comment.includes("*/")) block = { doc };
      return { text, comment, doc };
    }
    return { text, comment: "", doc: false };
  });
}

/** Rust の `#[cfg(test)]` から後ろを落とす。テストのモジュールはファイルの末尾に置いてある */
function productionPart(file: string, body: string): string {
  if (!file.endsWith(".rs")) return body;
  const at = body.search(/^\s*#\[cfg\(test\)\]/m);
  return at < 0 ? body : body.slice(0, at);
}

function scan() {
  const found = { suppression: [] as string[], keepWord: [] as string[] };
  const files = [SRC, ...rustRoots()]
    .flatMap((root) => sourceFiles(root, { includeTests: false }))
    .filter((file) => /\.(tsx?|rs)$/.test(file));

  for (const file of files) {
    const name = relative(REPO_ROOT, file);
    commentLines(productionPart(file, readFileSync(file, "utf8"))).forEach((line, index) => {
      const at = `${name}:${index + 1}`;
      if (SUPPRESSION.test(line.text)) found.suppression.push(at);
      if (!line.doc && KEEP_WORD.test(line.comment)) found.keepWord.push(at);
    });
  }
  return { found, files: files.length };
}

describe("lint の抑止と「消さないで」の文の数が基準と一致する", () => {
  const { found, files } = scan();

  it("本番のソースを歩けている", () => {
    expect(
      files,
      `本番のソースを ${files} 個しか拾えていない。走査が空振りしている`,
    ).toBeGreaterThan(MIN_FILES);
  });

  it("lint の抑止の数", () => {
    expect(
      found.suppression.length,
      [
        `lint の抑止が ${found.suppression.length} 件で、BASELINE.suppression と違う。`,
        "減ったなら BASELINE を下げること。増えたなら、正しさや安全を守る規則は抑止せず指された所を直し、",
        "誤検知か好みの規則なら理由を同じ行に書いたうえで別の抑止を片付けて数を保つこと",
        "（CONTRIBUTING.md「コメントの書き方」）:",
        ...found.suppression,
      ].join("\n"),
    ).toBe(BASELINE.suppression);
  });

  it("「消さないで」の類の文の数（doc を除く）", () => {
    expect(
      found.keepWord.length,
      [
        `「消さないこと」「変えないで」の類のコメントが ${found.keepWord.length} 件で、BASELINE.keepWord と違う。`,
        "減ったなら BASELINE を下げること。増えたなら、守りたいことを型・実行時の検査・テスト・lint に移して文を消すこと。",
        "呼び出し側が守る約束は、公開 API の doc（/** */ か ///）に書く（CONTRIBUTING.md「コメントの書き方」）:",
        ...found.keepWord,
      ].join("\n"),
    ).toBe(BASELINE.keepWord);
  });

  it("綴りの判定", () => {
    for (const hit of [
      "    // eslint-disable-next-line react-hooks/exhaustive-deps",
      "// @ts-nocheck",
      "#[allow(dead_code)]",
      "#[expect(dead_code)]",
      "#[cfg_attr(test, allow(dead_code))]",
      "    #[cfg_attr(not(test), expect(unused))]",
    ]) {
      expect(SUPPRESSION.test(hit), hit).toBe(true);
    }
    expect(SUPPRESSION.test("/// `#[allow(dead_code)]` を付けない")).toBe(false);

    for (const hit of [
      "順序を変えないこと",
      "ここは消さないで",
      "この順は変えてはいけない",
      "IMPORTANT: keep",
      "DO NOT REMOVE",
    ]) {
      expect(KEEP_WORD.test(hit), hit).toBe(true);
    }
    expect(KEEP_WORD.test("変えない値を定数にする")).toBe(false);
  });

  it("コメントと doc の見分け", () => {
    const lines = commentLines(
      [
        "// 普通",
        "/// doc",
        "/**",
        " * doc の続き",
        " */",
        "/* 普通の塊",
        " * 続き */",
        'const a = "変えないこと";',
      ].join("\n"),
    );
    expect(lines.map((l) => [l.comment !== "", l.doc])).toEqual([
      [true, false],
      [true, true],
      [true, true],
      [true, true],
      [true, true],
      [true, false],
      [true, false],
      [false, false],
    ]);
  });
});
