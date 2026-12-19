import { describe, expect, test } from "vitest";
import { selectHint } from "@/features/file-search/lib/selectHint";

/** 棋譜検索の下の行の「↑↓ 選択」に添えるキー（仕様の「画面に出す形」、AC-K35） */
describe("selectHint", () => {
  test("両方にキーがあれば2つを「・」で並べる（macOS の既定）", () => {
    expect(selectHint("⌃N", "⌃P")).toBe("↑↓ 選択（⌃N・⌃P も）");
  });

  test("片方にだけあれば、ある方だけ", () => {
    expect(selectHint("⌃N", null)).toBe("↑↓ 選択（⌃N も）");
    expect(selectHint(null, "Ctrl+P")).toBe("↑↓ 選択（Ctrl+P も）");
  });

  test("どちらにも無ければ何も添えない（Windows と Linux の既定）", () => {
    expect(selectHint(null, null)).toBe("↑↓ 選択");
  });
});
