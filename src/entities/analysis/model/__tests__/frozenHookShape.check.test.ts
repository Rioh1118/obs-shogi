import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "@/__tests__/walk";
import { codeOf } from "@/__tests__/sourceText";

const FROZEN: { path: string; fn: string }[] = [
  { path: "src/entities/analysis/model/useResultFlush.ts", fn: "useResultFlush" },
];

describe("初回の描画で凍るフック", () => {
  test.each(FROZEN)("$fn は凍る前に useRef と useCallback だけを置く", ({ path, fn }) => {
    const code = codeOf(readFileSync(join(REPO_ROOT, path), "utf8"));

    const head = code.slice(
      code.indexOf(`export function ${fn}`),
      code.indexOf("if (apiRef.current) return apiRef.current;"),
    );

    expect(head, `${path}: 早期 return が見つからない（この検査の前提が崩れている）`).not.toBe("");

    const offenders = (head.match(/^ {2}(?:const|let|var)\b[^\n]*/gm) ?? []).filter(
      (line) => !/\buse(?:Ref|Callback)\s*[<(]/.test(line),
    );

    expect(
      offenders,
      `${path}: 早期 return より上に useRef / useCallback 以外の宣言がある`,
    ).toEqual([]);
  });
});
