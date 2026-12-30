// @vitest-environment happy-dom
import type { AppConfigFailure } from "@/entities/app-config";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";

import { NotificationProvider } from "@/shared/lib/notification/provider";
import BootRoute from "@/pages/BootRoute";
import { RequireRootDir } from "@/app/routing/guards/RequireRootDir";

const state = {
  config: { root_dir: "/ws", engine_root: null } as {
    root_dir: string | null;
    engine_root: null;
  } | null,
  isLoading: false,
  error: null as AppConfigFailure | null,
};

vi.mock("@/entities/app-config", () => ({
  useAppConfig: () => ({ ...state, chooseRootDir: vi.fn() }),
}));

vi.mock("@/widgets/boot-splash/ui/BootSplash", () => ({ default: () => <div>splash</div> }));

const visited: string[] = [];
function Spy() {
  const { pathname } = useLocation();
  visited.push(pathname);
  if (visited.length > 20) throw new Error(`往復している: ${visited.slice(0, 8).join(" -> ")}`);
  return null;
}

afterEach(() => {
  cleanup();
  visited.length = 0;
});

function mountAt(path: string) {
  return render(
    <NotificationProvider>
      <MemoryRouter initialEntries={[path]}>
        <Spy />
        <Routes>
          <Route path="/" element={<BootRoute />} />
          <Route
            path="/app"
            element={
              <RequireRootDir>
                <div>app</div>
              </RequireRootDir>
            }
          />
        </Routes>
      </MemoryRouter>
    </NotificationProvider>,
  );
}

describe("起動エラーの画面", () => {
  it("設定の更新が落ちたあとでも、/ と /app を往復しない", () => {
    state.error = {
      title: "last_preset_id の保存に失敗しました",
      hint: "選び直す",
      detail: "読めない",
    };
    state.config = { root_dir: "/ws", engine_root: null };

    expect(() => mountAt("/app")).not.toThrow();
  });

  it("行き止まりにしない。選び直す手段を出す", () => {
    state.error = { title: "設定の読み込みに失敗しました", hint: "選び直す", detail: "読めない" };
    state.config = null;

    mountAt("/");

    expect(screen.getByRole("alert").textContent).toContain("設定の読み込みに失敗しました");
    expect(screen.getByRole("alert").textContent).toContain("読めない");
    expect(screen.getByRole("button", { name: "フォルダを選択…" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "ウィンドウを閉じる" })).toBeTruthy();
  });
});
