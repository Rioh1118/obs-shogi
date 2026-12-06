import { describe, expect, test } from "vitest";
import { pairHint } from "../shortcutHints";

/** 局面ナビゲーションの下の行の案内（仕様の「画面に出す形」、AC-K35） */
describe("pairHint", () => {
  test("両方にキーがあれば、キーと語を「/」でつなぐ（既定）", () => {
    expect(pairHint({ key: "H", label: "手順移動" }, { key: "L", label: "分岐移動" })).toBe(
      "[H/L] 手順移動/分岐移動",
    );
  });

  test("2つの語が同じなら1つにまとめる", () => {
    expect(pairHint({ key: "J", label: "分岐選択" }, { key: "K", label: "分岐選択" })).toBe(
      "[J/K] 分岐選択",
    );
  });

  test("片方にだけあれば、ある方だけ", () => {
    expect(pairHint({ key: null, label: "手順移動" }, { key: "L", label: "分岐移動" })).toBe(
      "[L] 分岐移動",
    );
    expect(pairHint({ key: "J", label: "分岐選択" }, { key: null, label: "分岐選択" })).toBe(
      "[J] 分岐選択",
    );
  });

  test("どちらにも無ければ案内を出さない", () => {
    expect(pairHint({ key: null, label: "手順移動" }, { key: null, label: "分岐移動" })).toBeNull();
  });
});
