import { describe, expect, test } from "vitest";
import {
  resolveWorkspaceLayout,
  WORKSPACE_LAYOUTS,
} from "@/entities/app-config/model/workspaceLayout";

describe("作業画面の配置", () => {
  test.each([undefined, null, "", "narrow"])("保存した値が %j なら、標準にする", (saved) => {
    expect(resolveWorkspaceLayout(saved)).toBe("standard");
  });

  test("選択肢の値は、そのまま使用する", () => {
    expect(WORKSPACE_LAYOUTS.map(({ key }) => resolveWorkspaceLayout(key))).toEqual([
      "standard",
      "wide-board",
    ]);
  });
});
