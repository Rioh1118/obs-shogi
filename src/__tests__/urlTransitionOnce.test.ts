import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";
import { codeOf } from "@/__tests__/sourceText";

const MOVERS = ["updateParams", "openModal", "closeModal"] as const;

const MIN_SCANNED = 8;

const SELF = "src/__tests__/urlTransitionOnce.test.ts";

const CALL = new RegExp(String.raw`^[ \t]*(?:await |void )?(${MOVERS.join("|")})\s*\(`, "gm");

const DEFINITION = "src/shared/lib/router/useURLParams.ts";

function offencesIn(file: string, body: string): string[] {
  return body
    .split(/\n\s*\n|^[ \t]*return\b[^\n]*$/m)
    .flatMap((block) => {
      const calls = [...block.matchAll(CALL)].map((found) => found[1]);
      if (calls.length < 2) return [];
      return [`${file}  ${calls.join(" → ")}`];
    })
    .slice(0, 5);
}

function scan(): { scanned: number; offences: string[] } {
  let scanned = 0;
  const offences: string[] = [];

  for (const file of tsFiles(SRC)) {
    const name = relative(REPO_ROOT, file);
    if (name === SELF || name === DEFINITION) continue;

    const body = codeOf(readFileSync(join(REPO_ROOT, name), "utf8"));
    if (!CALL.test(body)) continue;
    CALL.lastIndex = 0;

    scanned++;
    offences.push(...offencesIn(name, body));
  }

  return { scanned, offences };
}

describe("URL を動かす呼び出し", () => {
  it("走査が呼び出し元を見つけている", () => {
    expect(scan().scanned).toBeGreaterThan(MIN_SCANNED);
  });

  it("同じ流れの中で2回動かしていない", () => {
    expect(
      scan().offences,
      "URL を動かす呼び出しが同じ流れの中で2回並んでいる。" +
        "2本目はその描画で捕まえた `searchParams` から組み直すので、" +
        "**1本目より前の状態を書き戻す**。1回にまとめること" +
        "（消したい欄は `undefined` を渡せば同じ呼び出しで落ちる）",
    ).toEqual([]);
  });
});
