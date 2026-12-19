import { execFileSync } from "node:child_process";
import { describe, expect, test } from "vitest";
import { REPO_ROOT } from "@/__tests__/walk";

/**
 * 役割を言わないファイル名とディレクトリ名（`utils` `common` `misc`）を作らない（R-RES-2）。
 *
 * 置き場の名前が役割を言わないと、何でも入る場所になり、責務の境界が消える。
 */

const VAGUE = /^(?:utils?|common|misc)$|[a-z]Utils?$|_utils?$/i;

const ROOTS = ["src", "src-tauri/src", "src-tauri/crates"];

/** 走査が空振りして「0件」になったことを「違反が無い」と読ませないための下限 */
const MIN_PATHS = 1000;

function trackedPaths(): string[] {
  return execFileSync("git", ["ls-files", "-z", "--", ...ROOTS], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  })
    .split("\0")
    .filter(Boolean);
}

function vagueSegmentsOf(path: string): string[] {
  return path
    .split("/")
    .map((segment) => segment.replace(/(?:\.(?:test|check))?\.[^.]+$/, ""))
    .filter((stem) => VAGUE.test(stem));
}

describe("役割を言わない名前", () => {
  test("`utils` `common` `misc` の名前のファイルとディレクトリが無い", () => {
    const paths = trackedPaths();
    expect(paths.length, "走査が空振りしている").toBeGreaterThanOrEqual(MIN_PATHS);

    const offenders = paths.filter((path) => vagueSegmentsOf(path).length > 0);
    expect(offenders, "ファイルの役割を1文で言える名前にすること").toEqual([]);
  });

  test("判定そのもの", () => {
    expect(vagueSegmentsOf("src/shared/lib/utils.ts")).toEqual(["utils"]);
    expect(vagueSegmentsOf("src/shared/common/index.ts")).toEqual(["common"]);
    expect(vagueSegmentsOf("src/widgets/board/lib/boardUtils.ts")).toEqual(["boardUtils"]);
    expect(vagueSegmentsOf("src-tauri/src/misc.rs")).toEqual(["misc"]);
    expect(vagueSegmentsOf("src-tauri/src/file_utils.rs")).toEqual(["file_utils"]);
    expect(vagueSegmentsOf("src/widgets/board/lib/boardCoords.ts")).toEqual([]);
    expect(vagueSegmentsOf("src/shared/lib/commonPrefix.ts")).toEqual([]);
  });
});
