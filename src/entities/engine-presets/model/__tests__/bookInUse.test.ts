import { describe, expect, test } from "vitest";

import { bookInUse } from "@/entities/engine-presets/model/types";

describe("bookInUse", () => {
  test("使うと言っていて、パスがあるときだけ使う", () => {
    expect(bookInUse({ bookEnabled: true, bookFilePath: "/ai/hao/book/a.db" })).toBe(true);
  });

  test("使わないと言っていれば、パスが残っていても使わない", () => {
    expect(bookInUse({ bookEnabled: false, bookFilePath: "/ai/hao/book/a.db" })).toBe(false);
  });

  test("使うと言っていても、パスが空なら使わない", () => {
    expect(bookInUse({ bookEnabled: true, bookFilePath: null })).toBe(false);
    expect(bookInUse({ bookEnabled: true, bookFilePath: "  " })).toBe(false);
  });
});
