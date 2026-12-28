import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";
import { codeOf } from "@/__tests__/sourceText";

const OWNER = "src/entities/engine-presets/lib/runtimeConfig.ts";

const FIELDS = ["enginePath", "evalPath"] as const;

const MIN_SCANNED = 100;

function assemblesConfig(body: string): boolean {
  return body.split("{").some((chunk) => {
    const block = chunk.slice(0, chunk.indexOf("}"));
    return FIELDS.every((field) => block.includes(field)) && /preset/i.test(block);
  });
}

function scan(): { scanned: number; offences: string[] } {
  let scanned = 0;
  const offences: string[] = [];

  for (const file of tsFiles(SRC, { includeTests: false })) {
    const name = relative(REPO_ROOT, file);
    if (name === OWNER) continue;

    scanned++;
    if (assemblesConfig(codeOf(readFileSync(join(REPO_ROOT, name), "utf8")))) {
      offences.push(name);
    }
  }

  return { scanned, offences };
}

describe("エンジンの設定を組む関数", () => {
  it("走査がソースを見つけている", () => {
    expect(scan().scanned).toBeGreaterThan(MIN_SCANNED);
  });

  it("持ち主の組み立てを拾える", () => {
    expect(assemblesConfig(codeOf(readFileSync(join(REPO_ROOT, OWNER), "utf8")))).toBe(true);
  });

  it("持ち主の外で組んでいない", () => {
    expect(
      scan().offences,
      `${OWNER} の \`runtimeConfigOf\` の外で \`EngineRuntimeConfig\` を組んでいる。` +
        "2箇所に在ると、必須欄が増える場合を除いて**tsc は片方だけ直しても通る** ——" +
        "「検討では定跡を読むのに対局では読まない」が起動するまで分からない。" +
        "`runtimeConfigOf` を呼ぶこと",
    ).toEqual([]);
  });
});
