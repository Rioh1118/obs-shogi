import { describe, expect, test } from "vitest";
import { resolveDockTabs } from "@/entities/dock/lib/tabs";
import { DOCK_VIEWS } from "@/entities/dock/model/views";

/**
 * 本物の一覧に当てる。一覧と解決の検査（`lib/__tests__/tabs.test.ts`）はビューの一覧を差し替えるので、
 * 実在するビューの素性をそこでは見ていない。
 */
describe("ドックのビューの一覧", () => {
  /**
   * `resolveDockTabs` は「返る一覧は1枚以上ある」と名乗り、`resolveDockView` はその前提で
   * `tabs[0]` を返す。`noUncheckedIndexedAccess` が無いので tsc は止めない。
   *
   * 全部を外せる一覧では、設定に `dock_tabs: []` を持っている利用者の画面で `undefined` が
   * ビューの綴りとして返り、`Dock` の分割代入が落ちる。ドックの境界の外なので、unmount されるのは
   * 作業画面ごと。設定に残るので開き直しても同じ。
   */
  test("外せないビューが1枚以上ある", () => {
    expect(DOCK_VIEWS.some((view) => !view.removable)).toBe(true);
  });

  /** 既定で出すものが1枚も無いと、設定を持たない利用者のドックが空になる */
  test("既定で出すビューが1枚以上ある", () => {
    expect(DOCK_VIEWS.some((view) => view.defaultVisible)).toBe(true);
  });

  test("綴りが重複していない", () => {
    const keys = DOCK_VIEWS.map((view) => view.key);

    expect(new Set(keys).size).toBe(keys.length);
  });

  /** AC-V1（`docs/spec/features/eval-view.md`）。推移は対局の後ろに出て、設定で外せる */
  test("推移のタブは並びの最後で、外せて、既定で出す", () => {
    expect(DOCK_VIEWS.map((view) => view.key)).toEqual(["analysis", "book", "play", "trend"]);
    expect(DOCK_VIEWS.find((view) => view.key === "trend")).toMatchObject({
      label: "推移",
      removable: true,
      defaultVisible: true,
    });
  });

  /** 推移を知らない前の版で設定「表示」を触った利用者にも、推移が出る */
  test("推移を知らなかった設定には、推移を末尾に足す", () => {
    expect(resolveDockTabs(["play", "analysis"], ["analysis", "book", "play"])).toEqual([
      "play",
      "analysis",
      "trend",
    ]);
  });
});
