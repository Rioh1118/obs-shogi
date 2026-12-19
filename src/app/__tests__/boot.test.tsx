// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import { startApp } from "@/app/boot";

vi.mock("@/app/App", () => {
  const mocked = { default: () => <p>アプリの本体</p> };
  return mocked satisfies typeof import("@/app/App");
});

describe("起動で棋譜の読み手を読み込む（移行の自動の比べの10）", () => {
  let container: HTMLDivElement;
  afterEach(() => container.remove());

  async function boot(loadWasm: () => Promise<void>) {
    container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    vi.spyOn(console, "error").mockImplementation(() => {});
    await act(() => startApp(root, loadWasm));
  }

  test("読み込めたら本体を描く", async () => {
    await boot(() => Promise.resolve());

    expect(container.textContent).toContain("アプリの本体");
  });

  test("読み込めなければ白い画面にせず、理由を出す", async () => {
    await boot(() => Promise.reject(new Error("WebAssembly.instantiate(): CompileError")));

    expect(container.textContent).not.toContain("アプリの本体");
    expect(container.textContent).toContain("画面を表示できませんでした。");
    expect(container.textContent).toContain("WebAssembly.instantiate(): CompileError");
    expect(container.textContent).toContain("棋譜の読み手（WebAssembly）を読み込めませんでした。");
  });
});
