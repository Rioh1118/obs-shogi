// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AppErrorBoundary, BOUNDARY_LABELS } from "@/shared/ui/AppErrorBoundary";
import { ErrorFallbackBody } from "@/shared/ui/error-fallback/ErrorFallbackBody";
import { FloatingErrorFallback } from "@/shared/ui/error-fallback/FloatingErrorFallback";

const noop = () => {};

const OVERLAY_ROOT_ID = "error-overlay-root";

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const root = document.createElement("div");
  root.id = OVERLAY_ROOT_ID;
  document.body.appendChild(root);
});

afterEach(() => {
  cleanup();
  document.getElementById(OVERLAY_ROOT_ID)?.remove();
  vi.restoreAllMocks();
});

describe("ErrorFallbackBody が出す原因", () => {
  test("例外の文言を画面に出す", () => {
    render(
      <ErrorFallbackBody
        label={BOUNDARY_LABELS.board}
        error={new Error("駒を置けない升がある")}
        reset={noop}
      />,
    );

    expect(screen.getByText(/駒を置けない升がある/)).toBeTruthy();
  });

  test("文字列が投げられても、そのまま出す", () => {
    render(<ErrorFallbackBody label={BOUNDARY_LABELS.board} error="文字列を投げた" reset={noop} />);

    expect(
      screen.getByText(/文字列を投げた/),
      "`error.message` で読むと undefined が画面に出る",
    ).toBeTruthy();
  });

  test("`Error` でも文字列でもない値は出さない", () => {
    render(
      <ErrorFallbackBody
        label={BOUNDARY_LABELS.board}
        error={{ code: 1 }}
        reset={noop}
        hint="棋譜を開き直してください。"
      />,
    );

    expect(screen.queryByText(/技術的な内容/)).toBeNull();
    expect(screen.getByText("棋譜を開き直してください。")).toBeTruthy();
  });

  test("unmount された範囲を名乗る", () => {
    render(<ErrorFallbackBody label={BOUNDARY_LABELS.analysis} error={null} reset={noop} />);

    expect(screen.getByText("検討を表示できませんでした。")).toBeTruthy();
  });
});

describe("FloatingErrorFallback の置き方", () => {
  test("コンテナへ入る。流れの中には出さない", () => {
    const { container } = render(
      <FloatingErrorFallback label={BOUNDARY_LABELS.modal} error={null} reset={noop} />,
    );

    expect(container.querySelector(".error-fallback"), "呼び出し元の流れに残っている").toBeNull();
    const overlay = document.getElementById(OVERLAY_ROOT_ID);
    expect(overlay?.querySelector(".error-fallback")).not.toBeNull();
  });

  test("2枚出しても、同じコンテナに並んで入る", () => {
    render(
      <>
        <FloatingErrorFallback label={BOUNDARY_LABELS.modal} error={null} reset={noop} />
        <FloatingErrorFallback label={BOUNDARY_LABELS.updater} error={null} reset={noop} />
      </>,
    );

    const items = document
      .getElementById(OVERLAY_ROOT_ID)
      ?.querySelectorAll(".error-overlay__item");
    expect(items?.length).toBe(2);
  });

  test("閉じられる", () => {
    render(<FloatingErrorFallback label={BOUNDARY_LABELS.modal} error={null} reset={noop} />);

    fireEvent.click(screen.getByText("閉じる"));

    expect(document.querySelector(".error-fallback")).toBeNull();
  });

  test("閉じても子は描き直さない", () => {
    let renders = 0;
    function Counting(): never {
      renders += 1;
      throw new Error("落ちた");
    }

    render(
      <AppErrorBoundary
        label={BOUNDARY_LABELS.modal}
        fallback={(view) => <FloatingErrorFallback {...view} />}
      >
        <Counting />
      </AppErrorBoundary>,
    );
    const before = renders;

    fireEvent.click(screen.getByText("閉じる"));

    expect(renders).toBe(before);
  });

  test("流れの中に出す本文には閉じる出口が無い", () => {
    render(<ErrorFallbackBody label={BOUNDARY_LABELS.board} error={null} reset={noop} />);

    expect(screen.queryByText("閉じる")).toBeNull();
  });
});
