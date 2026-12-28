import { describe, expect, test, vi } from "vitest";
import type { DockViewType } from "@/shared/lib/router/useURLParams";

const FAKE = vi.hoisted(() => [
  { key: "analysis", label: "検討", removable: false, defaultVisible: true },
  { key: "book", label: "定跡", removable: true, defaultVisible: true },
  { key: "engineLog", label: "エンジンログ", removable: true, defaultVisible: false },
]);

vi.mock("@/entities/dock/model/views", () => ({
  DOCK_VIEWS: FAKE,
  dockViewMeta: (key: string) => FAKE.find((v) => v.key === key),
  dockViewLabel: (key: string) => FAKE.find((v) => v.key === key)?.label ?? key,
}));

const { moveDockTab, resolveDockTabs, resolveDockView, resolveStartupTab, toggleDockTab } =
  await import("@/entities/dock/lib/tabs");

const view = (key: string) => key as DockViewType;
const list = (...keys: string[]) => keys.map(view);

const KNOWN = ["analysis", "book", "engineLog"];

describe("タブ一覧", () => {
  test("設定が無ければ、既定で出すことになっているものだけが並ぶ", () => {
    expect(resolveDockTabs(null, KNOWN)).toEqual(["analysis", "book"]);
  });

  test("設定の並び順のまま出す", () => {
    expect(resolveDockTabs(["book", "analysis"], KNOWN)).toEqual(["book", "analysis"]);
  });

  test("既定では出さないビューも、設定に在れば出す", () => {
    expect(resolveDockTabs(["analysis", "engineLog"], KNOWN)).toEqual(["analysis", "engineLog"]);
  });

  test("一覧に無い綴りは捨てる", () => {
    expect(resolveDockTabs(["analysis", "kifuGraph"], KNOWN)).toEqual(["analysis"]);
  });

  test("配列でない設定は、設定が無いものとして扱い、文字列でない要素は捨てる", () => {
    const broken = "book" as unknown as string[];

    expect(resolveDockTabs(broken, null)).toEqual(["analysis", "book"]);
    expect(resolveDockTabs(["engineLog", "analysis"], broken)).toEqual([
      "engineLog",
      "analysis",
      "book",
    ]);
    expect(resolveDockTabs([1, "analysis"] as unknown as string[], ["book"])).toEqual(["analysis"]);
  });

  test("同じ綴りが2つ在っても1つにする", () => {
    expect(resolveDockTabs(["book", "book", "analysis"], KNOWN)).toEqual(["book", "analysis"]);
  });

  test("選ぶ機会が無かったビューは、既定で出すものなら足す", () => {
    expect(resolveDockTabs(["analysis"], ["analysis", "engineLog"])).toEqual(["analysis", "book"]);
  });

  test("知っていた顔ぶれが残っていなければ、既定で出すものを足す", () => {
    expect(resolveDockTabs(["analysis"], null)).toEqual(["analysis", "book"]);
  });

  test("選べたのに入れなかったビューは足さない", () => {
    expect(resolveDockTabs(["analysis"], KNOWN)).toEqual(["analysis"]);
  });

  test("既定で出さないビューは、知らなかったとしても足さない", () => {
    expect(resolveDockTabs(["analysis", "book"], [])).toEqual(["analysis", "book"]);
  });

  test("外せないビューは、設定が落としていても入れ直す", () => {
    expect(resolveDockTabs(["book"], KNOWN)).toEqual(["book", "analysis"]);
    expect(resolveDockTabs([], KNOWN)).toEqual(["analysis"]);
  });
});

describe("いま出すビュー", () => {
  const tabs = list("analysis", "book");

  test("URL の綴りが最優先", () => {
    expect(resolveDockView(tabs, { fromUrl: "book", startupTab: "analysis" })).toBe("book");
  });

  test("URL が無ければ、起動時に開くと決めてあるタブ", () => {
    expect(resolveDockView(tabs, { startupTab: "book", lastTab: "analysis" })).toBe("book");
  });

  test("起動時のタブを決めていなければ、前回のもの", () => {
    expect(resolveDockView(tabs, { startupTab: null, lastTab: "book" })).toBe("book");
  });

  test("何も無ければ一覧の先頭", () => {
    expect(resolveDockView(tabs, {})).toBe("analysis");
  });

  test("一覧に無い綴りは、URL・起動時・前回のどれから来ても飛ばす", () => {
    const only = list("analysis");

    expect(resolveDockView(only, { fromUrl: "book", startupTab: "book", lastTab: "book" })).toBe(
      "analysis",
    );
  });
});

describe("起動時に開くタブ", () => {
  const tabs = list("analysis", "book");

  test("一覧に在れば、その綴り", () => {
    expect(resolveStartupTab(tabs, "book")).toBe("book");
  });

  test("一覧に無い綴りは「前回のもの」に落ちる", () => {
    expect(resolveStartupTab(list("analysis"), "book")).toBeNull();
  });

  test("一覧に無い綴りも「前回のもの」に落ちる", () => {
    expect(resolveStartupTab(tabs, "kifuGraph")).toBeNull();
    expect(resolveStartupTab(tabs, null)).toBeNull();
  });
});

describe("一覧の出し入れ", () => {
  test("入っていないものは末尾に足す", () => {
    expect(toggleDockTab(list("analysis"), view("book"))).toEqual(["analysis", "book"]);
  });

  test("入っているものは外す", () => {
    expect(toggleDockTab(list("analysis", "book"), view("book"))).toEqual(["analysis"]);
  });

  test("一覧に無ければ、外せないビューでも足す", () => {
    expect(toggleDockTab([], view("analysis"))).toEqual(["analysis"]);
  });

  test("外せないビューは外れない", () => {
    expect(toggleDockTab(list("analysis", "book"), view("analysis"))).toEqual(["analysis", "book"]);
  });
});

describe("並べ替え", () => {
  test("隣と入れ替える", () => {
    expect(moveDockTab(list("analysis", "book"), view("book"), -1)).toEqual(["book", "analysis"]);
    expect(moveDockTab(list("analysis", "book"), view("analysis"), 1)).toEqual([
      "book",
      "analysis",
    ]);
  });

  test("端で押しても動かない", () => {
    expect(moveDockTab(list("analysis", "book"), view("analysis"), -1)).toEqual([
      "analysis",
      "book",
    ]);
    expect(moveDockTab(list("analysis", "book"), view("book"), 1)).toEqual(["analysis", "book"]);
  });
});
