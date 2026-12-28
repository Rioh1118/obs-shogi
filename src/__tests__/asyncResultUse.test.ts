import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";
import { codeOf } from "@/__tests__/sourceText";

const MUST_READ = String.raw`(?:AsyncResult<|Promise<AnalysisStartOutcome>)`;

const DECLARES_MUST_READ = new RegExp(
  String.raw`(?:function\s+|const\s+)(\w+)[^;{}]*?:\s*${MUST_READ}`,
  "g",
);

const IGNORE_MARKER = "async-result-ignored:";

function bareCallOf(names: Set<string>): RegExp {
  const call = `(?:\\w+\\.)?(${[...names].join("|")})`;
  return new RegExp(`^[ \\t]*(?:void )?(?:await )?${call}\\([^\\n]*`, "gm");
}

describe("読まねばならない戻り値", () => {
  it("結果を読まずに呼んでいる箇所が無い", () => {
    const files = tsFiles(SRC);
    const sources = new Map(files.map((file) => [file, readFileSync(file, "utf8")]));
    const code = new Map([...sources].map(([file, body]) => [file, codeOf(body)]));

    const names = new Set<string>();
    for (const source of code.values()) {
      for (const match of source.matchAll(DECLARES_MUST_READ)) names.add(match[1]);
    }
    expect(
      names.size,
      `戻り値を読むべき関数を ${names.size} 件しか拾えていない。名前の集め方が壊れている`,
    ).toBeGreaterThanOrEqual(20);

    expect(names, "`AsyncResult<` の分岐が `MUST_READ` から落ちている").toContain("loadFileTree");
    expect(names, "`Promise<AnalysisStartOutcome>` の分岐が `MUST_READ` から落ちている").toContain(
      "requestStart",
    );

    const pattern = bareCallOf(names);
    const offenders: string[] = [];
    for (const [file, source] of sources) {
      const name = relative(REPO_ROOT, file);
      for (const match of source.matchAll(pattern)) {
        if (match[0].includes(IGNORE_MARKER)) continue;
        const line = source.slice(0, match.index).split("\n").length;
        offenders.push(`${name}:${line}  ${match[0].trim()}`);
      }
    }

    expect(
      offenders,
      [
        "戻り値を読まないと失敗が消える関数を、式文で呼んでいる。",
        "失敗も、握れなかった理由も、どこにも出ないまま次の行へ進む。",
        `読まないのが正しいなら、その行に // ${IGNORE_MARKER} <理由> を付けること。`,
        ...offenders,
      ].join("\n"),
    ).toEqual([]);
  });
});
