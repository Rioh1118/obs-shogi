// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const throwing = vi.hoisted(() => ({ play: false, analysis: false }));

vi.mock(
  "@/widgets/play-view/ui/PlayActions",
  () =>
    ({
      default: function PlayActions() {
        if (throwing.play) throw new Error("対局の記号の中で落ちた");
        return <button type="button">投了する</button>;
      },
    }) satisfies typeof import("@/widgets/play-view/ui/PlayActions"),
);

vi.mock(
  "@/widgets/analysis-pane/ui/AnalysisControls",
  () =>
    ({
      default: function AnalysisControls() {
        if (throwing.analysis) throw new Error("検討の操作の中で落ちた");
        return <button type="button">検討を始める</button>;
      },
    }) satisfies typeof import("@/widgets/analysis-pane/ui/AnalysisControls"),
);

const { default: DockActions } = await import("@/pages/DockActions");

afterEach(() => {
  cleanup();
  throwing.play = false;
  throwing.analysis = false;
  vi.restoreAllMocks();
});

describe("どのタブでも出す操作の境界", () => {
  test("検討と盤の操作が落ちても、投了と中断は残る", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    throwing.analysis = true;
    render(<DockActions />);

    expect(screen.getByRole("button", { name: "投了する" })).toBeTruthy();
    expect(screen.getByText("検討と盤の操作を表示できませんでした。")).toBeTruthy();
  });

  test("対局の記号が落ちても、検討と盤の操作は残る", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    throwing.play = true;
    render(<DockActions />);

    expect(screen.getByRole("button", { name: "検討を始める" })).toBeTruthy();
    expect(screen.getByText("対局の記号を表示できませんでした。")).toBeTruthy();
  });
});
