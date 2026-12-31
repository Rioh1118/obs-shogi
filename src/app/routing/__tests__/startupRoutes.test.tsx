// @vitest-environment happy-dom
import type { AppConfigFailure } from "@/entities/app-config";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import { MemoryRouter, Route, Routes, useLocation, useNavigationType } from "react-router";
import { NotificationProvider } from "@/shared/lib/notification/provider";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";

beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
});

const state = {
  config: null as { root_dir: string | null } | null,
  isLoading: false,
  error: null as AppConfigFailure | null,
};
const chooseRootDir = vi.fn<(opts: { force: boolean }) => AsyncResult<string | null, string>>();

vi.mock("@/entities/app-config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/app-config")>();
  const mocked = {
    ...actual,
    useAppConfig: (() => ({ ...state, chooseRootDir })) as unknown as typeof actual.useAppConfig,
  };
  return mocked satisfies typeof import("@/entities/app-config");
});
vi.mock(
  "@/widgets/boot-splash/ui/BootSplash",
  () =>
    ({
      default: () => <div>splash</div>,
    }) satisfies typeof import("@/widgets/boot-splash/ui/BootSplash"),
);
vi.mock("@/app/routing/RuntimeShell", async () => {
  const { Outlet } = await import("react-router");
  return {
    default: () => <Outlet />,
  } satisfies typeof import("@/app/routing/RuntimeShell");
});
vi.mock("@/pages/AppLayout", async () => {
  const { Outlet } = await import("react-router");
  return {
    default: () => (
      <div data-testid="layout">
        <Outlet />
      </div>
    ),
  } satisfies typeof import("@/pages/AppLayout");
});
vi.mock(
  "@/widgets/file-tree/ui/FileTree",
  () =>
    ({
      default: () => <div data-testid="filetree" />,
    }) satisfies typeof import("@/widgets/file-tree/ui/FileTree"),
);

vi.mock("@/features/settings/model/useGuideCommand", () => {
  const mocked = { useGuideCommand: () => {} };
  return mocked satisfies typeof import("@/features/settings/model/useGuideCommand");
});

const { default: AppRouter } = await import("@/app/routing/AppRouter");
const { RequireRootDir } = await import("@/app/routing/guards/RequireRootDir");

let at = { pathname: "", navigationType: "" };
function Probe() {
  const location = useLocation();
  at = { pathname: location.pathname, navigationType: useNavigationType() };
  return null;
}

function mountApp(path: string) {
  return render(
    <NotificationProvider>
      <MemoryRouter initialEntries={[path]}>
        <Probe />
        <AppRouter />
      </MemoryRouter>
    </NotificationProvider>,
  );
}

beforeEach(() => {
  state.config = null;
  state.isLoading = false;
  state.error = null;
  chooseRootDir.mockReset();
  at = { pathname: "", navigationType: "" };
});
afterEach(cleanup);

describe("起動の画面", () => {
  test("設定を読んでいる間は起動画面を出す", () => {
    state.isLoading = true;
    state.config = { root_dir: "/ws" };
    mountApp("/");

    expect(screen.getByText("splash")).toBeTruthy();
    expect(at.pathname).toBe("/");
  });

  test("ルートが無ければフォルダを選ばせる", () => {
    state.config = { root_dir: null };
    mountApp("/");

    expect(screen.getByRole("heading", { name: /棋譜を保存するフォルダを/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "フォルダを選択…" })).toBeTruthy();
    expect(at.pathname).toBe("/");
  });

  test("ルートがあれば、履歴を積まずにファイルツリーへ着く", () => {
    state.config = { root_dir: "/ws" };
    mountApp("/");

    expect(at).toEqual({ pathname: "/app/panel/filetree", navigationType: "REPLACE" });
    expect(screen.getByTestId("layout").contains(screen.getByTestId("filetree"))).toBe(true);
  });

  test("フォルダを選べたら、履歴を積まずに作業画面へ移る", async () => {
    state.config = { root_dir: null };
    chooseRootDir.mockResolvedValue(Ok("/ws"));
    mountApp("/");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "フォルダを選択…" }));
    });

    expect(chooseRootDir).toHaveBeenCalledWith({ force: true });
    expect(at).toEqual({ pathname: "/app/panel/filetree", navigationType: "REPLACE" });
  });

  test("選ばずに閉じたら動かない", async () => {
    state.config = { root_dir: null };
    chooseRootDir.mockResolvedValue(Ok(null));
    mountApp("/");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "フォルダを選択…" }));
    });

    expect(at.pathname).toBe("/");
  });

  test("選んだ後に失敗したら、理由を出して、選び直せる", async () => {
    state.error = { title: "設定の読み込みに失敗しました", hint: "選び直す", detail: "読めない" };
    chooseRootDir.mockResolvedValue(Err("書けない"));
    mountApp("/");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "フォルダを選択…" }));
    });

    const alert = screen.getByRole("alert").textContent;
    expect(alert).toContain("ワークスペースを開けませんでした");
    expect(alert).toContain("書けない");
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "フォルダを選択…" }).disabled,
    ).toBe(false);
    expect(at.pathname).toBe("/");
  });

  test("設定が読めなかった画面でも、選べたら作業画面へ移る", async () => {
    state.error = { title: "設定の読み込みに失敗しました", hint: "選び直す", detail: "読めない" };
    chooseRootDir.mockResolvedValue(Ok("/ws"));
    mountApp("/");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "フォルダを選択…" }));
    });

    expect(at).toEqual({ pathname: "/app/panel/filetree", navigationType: "REPLACE" });
  });
});

describe("作業画面の前の検査", () => {
  function mountGuard() {
    return render(
      <MemoryRouter initialEntries={["/app"]}>
        <Probe />
        <Routes>
          <Route path="/" element={<div>root</div>} />
          <Route
            path="/app"
            element={
              <RequireRootDir>
                <div>app</div>
              </RequireRootDir>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
  }

  test("初めて読んでいる間は起動画面を出し、中身を描かない", () => {
    state.isLoading = true;
    mountGuard();

    expect(screen.getByText("splash")).toBeTruthy();
    expect(screen.queryByText("app")).toBeNull();
  });

  test("読み直している間は、前の設定のまま中身を描き続ける", () => {
    state.isLoading = true;
    state.config = { root_dir: "/ws" };
    mountGuard();

    expect(screen.getByText("app")).toBeTruthy();
  });

  test("ルートが無ければ、履歴を積まずに最初の画面へ戻す", () => {
    state.config = { root_dir: null };
    mountGuard();

    expect(at).toEqual({ pathname: "/", navigationType: "REPLACE" });
  });

  test("設定が読めていなければ最初の画面へ戻す", () => {
    mountGuard();

    expect(at.pathname).toBe("/");
  });

  test("ルートがあっても、失敗が立っていれば最初の画面へ戻す", () => {
    state.config = { root_dir: "/ws" };
    state.error = { title: "設定の保存に失敗しました", hint: "選び直す", detail: "読めない" };
    mountGuard();

    expect(at).toEqual({ pathname: "/", navigationType: "REPLACE" });
  });

  test("ルートがあれば中身を描く", () => {
    state.config = { root_dir: "/ws" };
    mountGuard();

    expect(screen.getByText("app")).toBeTruthy();
    expect(at.pathname).toBe("/app");
  });
});
