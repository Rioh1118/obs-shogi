// @vitest-environment happy-dom
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NotificationProvider } from "@/shared/lib/notification/provider";
import { MemoryRouter, Route, Routes } from "react-router";

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ minimize: vi.fn(), toggleMaximize: vi.fn(), close: vi.fn() }),
}));

vi.mock("@/entities/app-config", () => ({
  useAppConfig: () => ({ config: { root_dir: "/ws" }, isLoading: false, error: null }),
}));

vi.mock("@/app/providers/RuntimeProviders", () => ({
  RuntimeProviders: ({ children }: { children: ReactNode }) => children,
}));

const { default: RuntimeShell } = await import("@/app/routing/RuntimeShell");

function Throwing(): ReactNode {
  throw new Error("ペインの中で落ちた");
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("RuntimeShell の境界", () => {
  test("`/app` の下の例外を受け止め、TitleBar を残す", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/app"]}>
        <Routes>
          <Route element={<RuntimeShell />}>
            <Route path="/app" element={<Throwing />} />
          </Route>
        </Routes>
      </MemoryRouter>,
      { wrapper: NotificationProvider },
    );

    expect(screen.getByText("作業画面を表示できませんでした。")).toBeTruthy();
    expect(
      container.querySelector(".titlebar"),
      "タイトルバーまで unmount すると、ウィンドウを動かすことも閉じることもできなくなる",
    ).not.toBeNull();
  });
});
