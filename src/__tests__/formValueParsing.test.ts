import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";
import { codeOf } from "@/__tests__/sourceText";

const MIN_SCANNED = 15;

const PARSED_IN_PLACE =
  /\b(?:Number|parseInt|parseFloat)\s*\(\s*\w+\.(?:target|currentTarget)\.value\b|\.(?:target|currentTarget)\.valueAsNumber\b/g;

const TOUCHES_INPUT = /\.(?:target|currentTarget)\.value\b/;

function scan(): { scanned: number; offences: string[] } {
  let scanned = 0;
  const offences: string[] = [];

  for (const file of tsFiles(SRC)) {
    const name = relative(REPO_ROOT, file);
    if (name === SELF) continue;

    const body = codeOf(readFileSync(join(REPO_ROOT, name), "utf8"));
    if (TOUCHES_INPUT.test(body)) scanned++;

    for (const found of body.matchAll(PARSED_IN_PLACE)) {
      offences.push(`${name}  ${found[0]}`);
    }
  }

  return { scanned, offences };
}

const SELF = "src/__tests__/formValueParsing.test.ts";

describe("入力欄の値", () => {
  it("走査が欄を触っているファイルを見つけている", () => {
    expect(scan().scanned).toBeGreaterThan(MIN_SCANNED);
  });

  it("欄の値をその場で数へ直していない", () => {
    expect(
      scan().offences,
      "入力欄の値をその場で数へ直している。数でない入力は `NaN` になり、" +
        "`Math.max` も `Math.trunc` も吸わずに境界まで通る（`JSON` は `null` に変える）。" +
        "**欄は文字列のまま持ち、数に直すのは送る直前の1箇所だけ**にすること",
    ).toEqual([]);
  });
});
