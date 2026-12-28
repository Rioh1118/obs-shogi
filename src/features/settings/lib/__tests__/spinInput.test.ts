import { describe, expect, test } from "vitest";

import { commitSpinInput } from "@/features/settings/lib/spinInput";

describe("commitSpinInput（欄の読み替え）", () => {
  const def = { name: "USI_Hash", type: "spin" as const, default: 16, min: 1, max: 4096 };

  test("全角数字と桁区切りを読む", () => {
    expect(commitSpinInput(def, null, "１，０２４")).toBe("1024");
  });

  test("範囲の外の値は、範囲の端の値にする", () => {
    expect(commitSpinInput(def, null, "99999")).toBe("4096");
    expect(commitSpinInput(def, null, "0")).toBe("1");
  });

  test("空ならエンジン既定。もともと値が無ければ確定しない", () => {
    expect(commitSpinInput(def, "256", "")).toBeNull();
    expect(commitSpinInput(def, null, " ")).toBeUndefined();
  });

  test("読めない・保存済みと同じなら確定しない", () => {
    expect(commitSpinInput(def, "4096", "abc")).toBeUndefined();
    expect(commitSpinInput(def, "4096", "99999")).toBeUndefined();
  });
});
