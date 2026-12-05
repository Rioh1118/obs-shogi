import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, SRC, rustRoots, sourceFiles } from "./walk";

/**
 * 本番のソースに、lint の抑止と「消さないで」の類の文が増えていないこと。
 *
 * どちらも、守りたいことを文で済ませた跡。抑止は規則が誤検知か好みのときだけ置け、
 * 「消さないこと」「変えないこと」は型・実行時の検査・テスト・lint に移してから消す
 * （`CONTRIBUTING.md`「コメントの書き方」）。
 *
 * **基準を動かしてよい向きは下げる方だけ。** 片付けたら `BASELINE` を下げる。
 */
const BASELINE = { suppression: 6, keepWord: 6 };

/** 本番のソースの数。走査が空振りして「0件」になったことを「違反が無い」と読ませないための下限 */
const MIN_FILES = 300;

const SUPPRESSION = /eslint-disable|@ts-ignore|@ts-expect-error|^\s*#!?\[allow\(/;
const KEEP_WORD =
  /消さないこと|削除しないこと|変えないこと|触らないこと|外さないこと|\bIMPORTANT\b|do not (?:remove|change|touch)/i;

/** 行のうちコメントの部分。`//` の後か、ブロックコメントの続きの行 */
function commentPart(line: string): string {
  const slash = line.indexOf("//");
  if (slash >= 0) return line.slice(slash);
  return /^\s*(\/\*|\*)/.test(line) ? line : "";
}

function scan() {
  const found = { suppression: [] as string[], keepWord: [] as string[] };
  const files = [SRC, ...rustRoots()]
    .flatMap((root) => sourceFiles(root, { includeTests: false }))
    .filter((file) => /\.(tsx?|rs)$/.test(file));

  for (const file of files) {
    const name = relative(REPO_ROOT, file);
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, index) => {
        const at = `${name}:${index + 1}`;
        if (SUPPRESSION.test(line)) found.suppression.push(at);
        if (KEEP_WORD.test(commentPart(line))) found.keepWord.push(at);
      });
  }
  return { found, files: files.length };
}

describe("lint の抑止と「消さないで」の文が増えていない", () => {
  const { found, files } = scan();

  it("本番のソースを歩けている", () => {
    expect(files, "走査が空振りしている").toBeGreaterThan(MIN_FILES);
  });

  it("lint の抑止が基準を超えない", () => {
    expect(
      found.suppression.length,
      `lint の抑止が増えた。正しさを守る規則なら抑止せず、指された所を直すこと。誤検知か好みの規則なら理由を同じ行に書き、BASELINE を上げずに別の抑止を片付けること:\n${found.suppression.join("\n")}`,
    ).toBeLessThanOrEqual(BASELINE.suppression);
  });

  it("「消さないで」の類の文が基準を超えない", () => {
    expect(
      found.keepWord.length,
      `「消さないこと」「変えないこと」の類の文が増えた。守りたいことは型・実行時の検査・テスト・lint に移し、文は消すこと:\n${found.keepWord.join("\n")}`,
    ).toBeLessThanOrEqual(BASELINE.keepWord);
  });

  it("綴りの判定そのもの", () => {
    expect(SUPPRESSION.test("    // eslint-disable-next-line react-hooks/exhaustive-deps")).toBe(
      true,
    );
    expect(SUPPRESSION.test("#[allow(dead_code)]")).toBe(true);
    expect(SUPPRESSION.test("/// `#[allow(dead_code)]` を付けない")).toBe(false);
    expect(KEEP_WORD.test(commentPart("  // 順序を変えないこと"))).toBe(true);
    expect(KEEP_WORD.test(commentPart('const a = "変えないこと";'))).toBe(false);
  });
});
