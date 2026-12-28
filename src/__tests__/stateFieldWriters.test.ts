import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { REPO_ROOT } from "@/__tests__/walk";

const REDUCER = "src/entities/game/model/reducer.ts";

const WRITERS: Record<string, string[]> = {
  loadedAbsPath: ["game_loaded", "path_renamed", "reset_state"],
  boardSeq: ["game_loaded", "reset_state"],
  loadFailedAbsPath: ["game_loaded", "load_failed", "reset_state"],
  loadFailedSeq: ["game_loaded", "load_failed", "reset_state"],
};

function caseBlocks(source: string): Map<string, string> {
  const blocks = new Map<string, string>();
  const marks = [...source.matchAll(/^\s*case "([a-z_]+)":$/gm)];

  marks.forEach((mark, i) => {
    const start = mark.index + mark[0].length;
    const end = i + 1 < marks.length ? marks[i + 1].index : source.indexOf("\n    default:", start);
    blocks.set(mark[1], source.slice(start, end < 0 ? source.length : end));
  });

  return blocks;
}

function writes(block: string, field: string): boolean {
  if (block.includes("...initialGameState")) return true;
  return new RegExp(`(?:^|[{,])\\s*${field}\\s*:`, "m").test(block);
}

const reducerSource = readFileSync(join(REPO_ROOT, REDUCER), "utf8");

describe("欄を動かす action の集合", () => {
  test("reducer から引いた集合が、期待値と一致する", () => {
    const blocks = caseBlocks(reducerSource);
    expect(blocks.size, `${REDUCER} の case を読めていない`).toBeGreaterThan(5);

    const derived = Object.fromEntries(
      Object.keys(WRITERS).map((field) => [
        field,
        [...blocks].filter(([, block]) => writes(block, field)).map(([name]) => name),
      ]),
    );

    expect(
      derived,
      [
        "欄を動かす action が変わっている。",
        "**綴りを合わせるだけで閉じないこと**——この集合を根拠にした断定が",
        "コードと表に散っている。WRITERS の doc に一緒に直す場所を並べてある。",
      ].join("\n"),
    ).toEqual(
      Object.fromEntries(Object.entries(WRITERS).map(([field, names]) => [field, [...names]])),
    );
  });
});
