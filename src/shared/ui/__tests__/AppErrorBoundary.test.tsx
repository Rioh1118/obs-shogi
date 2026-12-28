// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  AppErrorBoundary,
  BOUNDARY_LABELS,
  type ErrorBoundaryView,
} from "@/shared/ui/AppErrorBoundary";

function Throwing({ value }: { value: unknown }): never {
  throw value;
}

function Child({ boom }: { boom: boolean }) {
  if (boom) throw new Error("子が落ちた");
  return <div data-testid="child" />;
}

const bare = (view: ErrorBoundaryView) => (
  <div data-testid="fallback">
    <span data-testid="caught">{String(view.error)}</span>
    <button type="button" onClick={view.reset}>
      リセット
    </button>
  </div>
);

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AppErrorBoundary が捕まえる値", () => {
  for (const [name, value] of [
    ["undefined", undefined],
    ["null", null],
    ["空文字", ""],
    ["0", 0],
    ["false", false],
  ] as const) {
    test(`${name} を投げても fallback に切り替える`, () => {
      let escaped = false;
      try {
        render(
          <AppErrorBoundary label={BOUNDARY_LABELS.board} fallback={bare}>
            <Throwing value={value} />
          </AppErrorBoundary>,
        );
      } catch {
        escaped = true;
      }

      expect(escaped, `${name} が境界を素通りした`).toBe(false);
      expect(screen.getByTestId("fallback")).toBeTruthy();
    });
  }
});

describe("AppErrorBoundary が fallback へ渡すもの", () => {
  test("投げられた値をそのまま渡す", () => {
    render(
      <AppErrorBoundary label={BOUNDARY_LABELS.board} fallback={bare}>
        <Throwing value={new Error("駒を置けない升がある")} />
      </AppErrorBoundary>,
    );

    expect(screen.getByTestId("caught").textContent).toContain("駒を置けない升がある");
  });

  test("名乗りをそのまま渡す", () => {
    let seen = "";
    render(
      <AppErrorBoundary
        label={BOUNDARY_LABELS.analysis}
        fallback={(view) => {
          seen = view.label;
          return null;
        }}
      >
        <Throwing value={new Error("落ちた")} />
      </AppErrorBoundary>,
    );

    expect(seen).toBe(BOUNDARY_LABELS.analysis);
  });
});

describe("AppErrorBoundary が残す記録", () => {
  test("どの境界が受けたかを添えて `console.error` に出す", () => {
    render(
      <AppErrorBoundary label={BOUNDARY_LABELS.analysis} fallback={bare}>
        <Throwing value={new Error("読み筋が組めない")} />
      </AppErrorBoundary>,
    );

    const calls = vi.mocked(console.error).mock.calls;
    expect(calls.some((args) => String(args[0]).includes("[AppErrorBoundary:検討]"))).toBe(true);
  });
});

describe("AppErrorBoundary の resetKeys", () => {
  test("鍵が変わったら子を描き直す", () => {
    const { rerender } = render(
      <AppErrorBoundary label={BOUNDARY_LABELS.board} resetKeys={["a"]} fallback={bare}>
        <Child boom />
      </AppErrorBoundary>,
    );
    expect(screen.getByTestId("fallback")).toBeTruthy();

    rerender(
      <AppErrorBoundary label={BOUNDARY_LABELS.board} resetKeys={["b"]} fallback={bare}>
        <Child boom={false} />
      </AppErrorBoundary>,
    );
    expect(screen.getByTestId("child")).toBeTruthy();
  });

  test("鍵が同じなら、描き直しても fallback のまま", () => {
    const { rerender } = render(
      <AppErrorBoundary label={BOUNDARY_LABELS.board} resetKeys={["a"]} fallback={bare}>
        <Child boom />
      </AppErrorBoundary>,
    );

    rerender(
      <AppErrorBoundary label={BOUNDARY_LABELS.board} resetKeys={["a"]} fallback={bare}>
        <Child boom={false} />
      </AppErrorBoundary>,
    );
    expect(
      screen.getByTestId("fallback"),
      "鍵が動いていないのに解けると、落ち続けるものを描き直し続けて fallback が出なくなる",
    ).toBeTruthy();
  });

  test("落ちている間に鍵が動いても、境界は捕まえ続ける", () => {
    const { rerender } = render(
      <AppErrorBoundary label={BOUNDARY_LABELS.board} resetKeys={["a"]} fallback={bare}>
        <Child boom />
      </AppErrorBoundary>,
    );

    rerender(
      <AppErrorBoundary label={BOUNDARY_LABELS.board} resetKeys={["b"]} fallback={bare}>
        <Child boom />
      </AppErrorBoundary>,
    );
    expect(screen.getByTestId("fallback")).toBeTruthy();

    rerender(
      <AppErrorBoundary label={BOUNDARY_LABELS.board} resetKeys={["c"]} fallback={bare}>
        <Child boom={false} />
      </AppErrorBoundary>,
    );
    expect(screen.getByTestId("child")).toBeTruthy();
  });

  test("`reset` は原因が残っていれば同じ画面に戻る", () => {
    render(
      <AppErrorBoundary label={BOUNDARY_LABELS.board} resetKeys={["a"]} fallback={bare}>
        <Child boom />
      </AppErrorBoundary>,
    );

    fireEvent.click(screen.getByText("リセット"));

    expect(
      screen.getByTestId("fallback"),
      "**いまの仕様。** 原因が境界の外にあるので `reset` では消えない。押しても変わらないことを利用者に伝える手段はまだ無い",
    ).toBeTruthy();
  });
});
