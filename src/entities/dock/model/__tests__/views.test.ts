import { describe, expect, test } from "vitest";
import { resolveDockTabs } from "@/entities/dock/lib/tabs";
import { DOCK_VIEWS } from "@/entities/dock/model/views";

describe("ドックのビューの一覧", () => {
  test("外せないビューが1枚以上ある", () => {
    expect(DOCK_VIEWS.some((view) => !view.removable)).toBe(true);
  });

  test("既定で出すビューが1枚以上ある", () => {
    expect(DOCK_VIEWS.some((view) => view.defaultVisible)).toBe(true);
  });

  test("綴りが重複していない", () => {
    const keys = DOCK_VIEWS.map((view) => view.key);

    expect(new Set(keys).size).toBe(keys.length);
  });

  test("推移のタブは並びの最後で、外せて、既定で出す", () => {
    expect(DOCK_VIEWS.map((view) => view.key)).toEqual(["analysis", "book", "play", "trend"]);
    expect(DOCK_VIEWS.find((view) => view.key === "trend")).toMatchObject({
      label: "推移",
      removable: true,
      defaultVisible: true,
    });
  });

  test("推移を知らなかった設定には、推移を末尾に足す", () => {
    expect(resolveDockTabs(["play", "analysis"], ["analysis", "book", "play"])).toEqual([
      "play",
      "analysis",
      "trend",
    ]);
  });
});
