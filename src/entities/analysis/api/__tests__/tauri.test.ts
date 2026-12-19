import { describe, expect, test } from "vitest";
import { isAnalysisStartNoEngine, isAnalysisStartUnreachable } from "@/entities/analysis/api/tauri";

describe.each([
  ["isAnalysisStartUnreachable", isAnalysisStartUnreachable, "unreachable"],
  ["isAnalysisStartNoEngine", isAnalysisStartNoEngine, "noEngine"],
] as const)("%s", (_, holds, flag) => {
  test("その印が true の断りだけを真にする", () => {
    expect(holds({ [flag]: true })).toBe(true);
    expect(holds({ [flag]: false })).toBe(false);
    expect(holds({ [flag]: "true" })).toBe(false);
    expect(holds({})).toBe(false);
  });

  test("オブジェクトでない値は投げずに偽にする", () => {
    expect(holds(null)).toBe(false);
    expect(holds(undefined)).toBe(false);
    expect(holds(flag)).toBe(false);
  });
});

test("2つの印は互いを読まない", () => {
  const noEngine = { unreachable: false, noEngine: true, message: "" };
  const unreachable = { unreachable: true, noEngine: false, message: "" };

  expect(isAnalysisStartUnreachable(noEngine)).toBe(false);
  expect(isAnalysisStartNoEngine(unreachable)).toBe(false);
});
