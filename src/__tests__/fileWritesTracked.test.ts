import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { describe, expect, it } from "vitest";
import { SRC, tsFiles } from "@/__tests__/walk";

const WRITE_COMMAND =
  /invoke(?:<[^>]*>)?\(\s*"((?:save|write|create|import|delete|rename|mv|backup|ensure)_\w+)"/g;

function writeCalls(): { at: string; command: string; tracked: boolean }[] {
  return tsFiles(SRC, { includeTests: false }).flatMap((path) => {
    const body = readFileSync(path, "utf8");
    return [...body.matchAll(WRITE_COMMAND)].map((m) => ({
      at: relative(SRC, path),
      command: m[1],
      tracked: /trackFileWrite\(\s*$/.test(body.slice(0, m.index)),
    }));
  });
}

describe("ファイルを書くコマンドは、ウィンドウを閉じる前の確認に数えられる", () => {
  const calls = writeCalls();

  it("書くコマンドの呼び出しを見つけている", () => {
    expect(calls.length).toBeGreaterThanOrEqual(18);
  });

  it("どれも trackFileWrite を通して呼ぶ", () => {
    expect(calls.filter((c) => !c.tracked).map((c) => `${c.at}: ${c.command}`)).toEqual([]);
  });
});
