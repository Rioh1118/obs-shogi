// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigationType } from "react-router";
import { BOUNDARY_LABELS } from "@/shared/ui/AppErrorBoundary";
import type { DockViewBindings } from "@/widgets/dock/model/bindings";

/**
 * ドックのタブ切替。表は `docs/state-transitions/dock-tabs.md`。
 *
 * ここが踏むのは D1（別のタブを選ぶ）と D2（見ているタブを一覧から外す）の行。
 * 解析そのものの遷移は `analysis.md` 側が持つ。unmount されても解析を止めないことは
 * ビューの側の検査（`analysisControlsLifetime.test.tsx`）が見る。ドックは解析を知らないので、
 * ここに置くと何も見ていない検査になる。
 *
 * 一覧は差し替える。外せないタブと外せるタブを1枚ずつ、本物の一覧に依らずに置くため。
 */
const FAKE = vi.hoisted(() => [
  { key: "analysis", label: "検討", removable: false, defaultVisible: true },
  { key: "book", label: "定跡", removable: true, defaultVisible: true },
]);

vi.mock("@/entities/dock/model/views", () => ({
  DOCK_VIEWS: FAKE,
  dockViewMeta: (key: string) => FAKE.find((v) => v.key === key),
  dockViewLabel: (key: string) => FAKE.find((v) => v.key === key)?.label ?? key,
}));

const config = vi.hoisted(() => ({
  current: null as Record<string, unknown> | null,
  setDisplayConfig: vi.fn(async () => ({ success: true as const, data: undefined })),
}));

vi.mock("@/entities/app-config", () => ({
  useAppConfig: () => ({ config: config.current, setDisplayConfig: config.setDisplayConfig }),
}));

const { default: Dock } = await import("@/widgets/dock/ui/Dock");

/** 落ちる部品。テストごとに1つだけ真にする */
const throwing = { book: false, bookControls: false, analysisMeta: false, actions: false };

function Actions() {
  if (throwing.actions) throw new Error("どのタブでも出す操作の中で落ちた");
  return <div data-testid="dock-actions" />;
}

const VIEWS = {
  analysis: {
    Body: () => <div data-testid="analysis-body" />,
    Controls: () => <div data-testid="analysis-controls" />,
    Meta: () => {
      if (throwing.analysisMeta) throw new Error("検討の添え書きの中で落ちた");
      return <div data-testid="analysis-meta" />;
    },
    boundary: BOUNDARY_LABELS.analysis,
    fallbackHint: "検討の案内",
  },
  book: {
    Body: () => {
      if (throwing.book) throw new Error("定跡ビューの中で落ちた");
      return <div data-testid="book-body" />;
    },
    Controls: () => {
      if (throwing.bookControls) throw new Error("定跡ビューの操作列の中で落ちた");
      return <div data-testid="book-controls" />;
    },
    boundary: BOUNDARY_LABELS.kifuStream,
    fallbackHint: "定跡の案内",
  },
} as unknown as DockViewBindings;

function mount(url = "/app") {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Dock views={VIEWS} actions={Actions} />
    </MemoryRouter>,
  );
}

const tab = (label: string) => screen.getByRole("tab", { name: label });

beforeEach(() => {
  config.current = null;
  config.setDisplayConfig.mockClear();
  throwing.book = false;
  throwing.bookControls = false;
  throwing.analysisMeta = false;
  throwing.actions = false;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ドックのタブ", () => {
  test("一覧に出るのは設定が並べたタブだけで、順番もそのまま", () => {
    config.current = { dock_tabs: ["book", "analysis"] };
    mount();

    expect(screen.getAllByRole("tab").map((el) => el.textContent)).toEqual(["定跡", "検討"]);
  });

  // (Ta, D1) —— 前のビューは unmount され、新しいビューが出る
  test("別のタブを選ぶと、前のビューは消えて新しいビューが出る", () => {
    mount();
    expect(screen.getByTestId("analysis-body")).toBeTruthy();

    fireEvent.click(tab("定跡"));

    expect(screen.queryByTestId("analysis-body")).toBeNull();
    expect(screen.getByTestId("book-body")).toBeTruthy();
  });

  test("ビューの操作列は選んでいるビューのものだけが出る", () => {
    mount();
    expect(screen.getByTestId("analysis-controls")).toBeTruthy();
    expect(screen.queryByTestId("book-controls")).toBeNull();

    fireEvent.click(tab("定跡"));

    expect(screen.getByTestId("book-controls")).toBeTruthy();
    expect(screen.queryByTestId("analysis-controls")).toBeNull();
  });

  test("どのタブでも出す操作は、タブを替えても出たまま", () => {
    mount();
    const before = screen.getByTestId("dock-actions");

    fireEvent.click(tab("定跡"));

    // 同じ節点が残る。描き直すと、押している最中のボタンや開いた説明が消える
    expect(screen.getByTestId("dock-actions")).toBe(before);
  });

  test("ビューが落ちても、どのタブでも出す操作は残る", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    throwing.book = true;
    mount("/app?dock=book");

    expect(screen.getByText("棋譜一覧を表示できませんでした。")).toBeTruthy();
    expect(screen.getByTestId("dock-actions")).toBeTruthy();
  });

  test("どのタブでも出す操作が落ちても、タブ列とビューは残る", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    throwing.actions = true;
    mount();

    expect(screen.getByText("ドックの操作を表示できませんでした。")).toBeTruthy();
    expect(screen.getByRole("tablist")).toBeTruthy();
    expect(screen.getByTestId("analysis-body")).toBeTruthy();
  });

  test("添え書きは、持っているビューを見ているときだけ出る", () => {
    const { container } = mount();
    expect(screen.getByTestId("analysis-meta")).toBeTruthy();

    fireEvent.click(tab("定跡"));

    expect(container.querySelector(".dock__meta")).toBeNull();
  });

  // (Tx, D1) —— リロードで戻る道は URL が持つ
  test("URL の `dock=` が指すタブで開く", () => {
    mount("/app?dock=book");

    expect(screen.getByTestId("book-body")).toBeTruthy();
    expect(tab("定跡").getAttribute("aria-selected")).toBe("true");
  });

  test("選んだタブは URL にも設定にも残す", () => {
    mount();

    fireEvent.click(tab("定跡"));

    expect(config.setDisplayConfig).toHaveBeenCalledWith({ dock_last_tab: "book" });
    expect(tab("定跡").getAttribute("aria-selected")).toBe("true");
  });

  /**
   * (Tx, D2) —— 見ているタブを一覧から外した回。
   *
   * **知っていた顔ぶれを一緒に置く。** 置かないと「まだ無かったビュー」と区別が付かず、
   * `resolveDockTabs` が既定で出すものを足し直す（→ `entities/dock/lib/tabs.ts`）。
   */
  test("いま見ているタブが一覧から外れたら、残っているタブへ落ちる", () => {
    config.current = { dock_tabs: ["analysis"], dock_tabs_known: ["analysis", "book", "play"] };
    mount("/app?dock=book");

    expect(screen.getByTestId("analysis-body")).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "定跡" })).toBeNull();
  });

  // 注1 —— `T0` から出るときに開くタブは設定が決める
  test("起動時に開くタブを決めてあれば、そこから始まる", () => {
    config.current = { dock_startup_tab: "book", dock_last_tab: "analysis" };
    mount();

    expect(screen.getByTestId("book-body")).toBeTruthy();
  });

  test("決めていなければ、前回のタブから始まる", () => {
    config.current = { dock_startup_tab: null, dock_last_tab: "book" };
    mount();

    expect(screen.getByTestId("book-body")).toBeTruthy();
  });

  // **操作列も境界の中に居ること。** 外に居ると、ここで落ちた回はドックの境界が
  // 受けず、1つ外（作業画面）まで unmount される —— 盤も棋譜一覧もヘッダも消える
  test("操作列が落ちても、unmount されるのはドックの中だけで、タブ列は残る", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    throwing.bookControls = true;
    mount("/app?dock=book");

    expect(screen.getByText("棋譜一覧を表示できませんでした。")).toBeTruthy();
    expect(screen.getByRole("tablist")).toBeTruthy();
  });

  test("添え書きが落ちても、unmount されるのはドックの中だけで、タブ列は残る", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    throwing.analysisMeta = true;
    mount();

    expect(screen.getByText("検討を表示できませんでした。")).toBeTruthy();
    expect(screen.getByRole("tablist")).toBeTruthy();
  });

  /**
   * `role="tablist"` は矢印での移動を期待させる役。名乗るなら持つこと
   * （`AnalysisControls` は持たないので `role="toolbar"` を名乗っていない）。
   */
  test("矢印でタブを移せて、選んでいないタブは Tab の順から外れる", () => {
    mount();

    fireEvent.keyDown(screen.getByRole("tablist"), { key: "ArrowRight" });

    expect(tab("定跡").getAttribute("aria-selected")).toBe("true");
    expect(tab("定跡").getAttribute("tabindex")).toBe("0");
    expect(tab("検討").getAttribute("tabindex")).toBe("-1");
  });

  // ⌥← ⌘← などは OS とブラウザのもの。タブの矢印は修飾キーを押していないときだけ受ける
  test("修飾キーを足した矢印ではタブを移さない", () => {
    mount();

    for (const modifier of ["altKey", "ctrlKey", "metaKey", "shiftKey"] as const) {
      fireEvent.keyDown(screen.getByRole("tablist"), { key: "ArrowRight", [modifier]: true });
      expect(tab("検討").getAttribute("aria-selected")).toBe("true");
    }
  });

  test("端で押すと反対の端へ回る", () => {
    mount();

    fireEvent.keyDown(screen.getByRole("tablist"), { key: "ArrowLeft" });

    expect(tab("定跡").getAttribute("aria-selected")).toBe("true");
  });

  test("ビューが落ちても、タブ列は残るので別のビューへ移れる", () => {
    // 境界が捕まえた例外は `componentDidCatch` と React の両方が出す。出力だけ黙らせる
    vi.spyOn(console, "error").mockImplementation(() => {});
    throwing.book = true;
    mount("/app?dock=book");

    expect(screen.getByText("棋譜一覧を表示できませんでした。")).toBeTruthy();

    fireEvent.click(tab("検討"));

    expect(screen.getByTestId("analysis-body")).toBeTruthy();
  });
});

describe("ドックのタブの細部", () => {
  const seen = { search: "", navigation: "" };

  function RouteProbe() {
    seen.search = useLocation().search;
    seen.navigation = useNavigationType();
    return null;
  }

  function mountWithProbe(url = "/app") {
    return render(
      <MemoryRouter initialEntries={[url]}>
        <Dock views={VIEWS} actions={Actions} />
        <RouteProbe />
      </MemoryRouter>,
    );
  }

  /** 積むと、戻るボタンが局面やモーダルの移動ではなくタブの往復を巻き戻す */
  test("タブを選ぶと URL を履歴に積まずに書き換える", () => {
    mountWithProbe();

    fireEvent.click(tab("定跡"));

    expect(new URLSearchParams(seen.search).get("dock")).toBe("book");
    expect(seen.navigation).toBe("REPLACE");
  });

  test("見ているタブを押し直しても設定へ書かない", () => {
    mount();

    fireEvent.click(tab("検討"));

    expect(config.setDisplayConfig).not.toHaveBeenCalled();
  });

  test("選んでいないタブは選ばれていないと名乗る", () => {
    mount();

    expect(tab("検討").getAttribute("aria-selected")).toBe("true");
    expect(tab("定跡").getAttribute("aria-selected")).toBe("false");
  });

  test("矢印は既定の動きを止めて、移した先のタブへフォーカスを渡す", () => {
    mount();

    const notPrevented = fireEvent.keyDown(screen.getByRole("tablist"), { key: "ArrowRight" });

    expect(notPrevented).toBe(false);
    expect(document.activeElement).toBe(tab("定跡"));
  });

  /** 残すと、続けて押した矢印が棋譜でなくタブを動かす */
  test("マウスで押したタブには、フォーカスを残さない", () => {
    mount();

    const focused = fireEvent.mouseDown(tab("定跡"));
    fireEvent.click(tab("定跡"));

    expect(focused).toBe(false);
    expect(tab("定跡").getAttribute("aria-selected")).toBe("true");
  });

  /** 止めると、移る先が無いのに、棋譜を動かす矢印まで消える */
  test("タブが1枚なら、矢印の既定の動きを止めない", () => {
    config.current = { dock_tabs: ["analysis"], dock_tabs_known: ["analysis", "book"] };
    mount();

    const notPrevented = fireEvent.keyDown(screen.getByRole("tablist"), { key: "ArrowRight" });

    expect(notPrevented).toBe(true);
    expect(tab("検討").getAttribute("aria-selected")).toBe("true");
  });

  /** 止めると、Tab でタブ列から出られなくなる */
  test("矢印でないキーはタブを動かさず、既定の動きも止めない", () => {
    mount();

    const notPrevented = fireEvent.keyDown(screen.getByRole("tablist"), { key: "Tab" });

    expect(notPrevented).toBe(true);
    expect(tab("検討").getAttribute("aria-selected")).toBe("true");
  });

  test("ビューが落ちたら、そのビューの次の一手を案内に出す", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    throwing.book = true;
    mount("/app?dock=book");

    expect(screen.getByText("定跡の案内")).toBeTruthy();
  });
});
