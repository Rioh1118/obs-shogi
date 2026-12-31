// @vitest-environment happy-dom
import type { AppConfigFailure } from "@/entities/app-config";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation, useNavigationType } from "react-router";
import type { ReactElement } from "react";
import { NotificationProvider } from "@/shared/lib/notification/provider";
import { Ok, type AsyncResult } from "@/shared/lib/result";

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

const { default: BootRoute } = await import("@/pages/BootRoute");

let at = { pathname: "", navigationType: "" };
function Arrived() {
  at = { pathname: useLocation().pathname, navigationType: useNavigationType() };
  return <div>arrived</div>;
}

function tree(start: ReactElement) {
  return (
    <NotificationProvider>
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route path="/" element={start} />
          <Route path="/app" element={<Arrived />} />
        </Routes>
      </MemoryRouter>
    </NotificationProvider>
  );
}

function mount(start: ReactElement) {
  return render(tree(start));
}

async function choose() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "フォルダを選択…" }));
  });
}

beforeEach(() => {
  state.config = null;
  state.isLoading = false;
  state.error = null;
  chooseRootDir.mockReset();
  at = { pathname: "", navigationType: "" };
});
afterEach(cleanup);

describe("起動画面から作業画面へ", () => {
  test("ルートがあれば、置き換えで作業画面へ移る", () => {
    state.config = { root_dir: "/ws" };
    mount(<BootRoute />);

    expect(at).toEqual({ pathname: "/app", navigationType: "REPLACE" });
  });

  test("フォルダを選べたら、置き換えで作業画面へ移る", async () => {
    state.config = { root_dir: null };
    chooseRootDir.mockResolvedValue(Ok("/ws"));
    mount(<BootRoute />);

    await choose();

    expect(at).toEqual({ pathname: "/app", navigationType: "REPLACE" });
  });

  test("設定が読めなかった画面でも、選べたら置き換えで移る", async () => {
    state.error = { title: "設定の読み込みに失敗しました", hint: "選び直す", detail: "読めない" };
    chooseRootDir.mockResolvedValue(Ok("/ws"));
    mount(<BootRoute />);

    await choose();

    expect(at).toEqual({ pathname: "/app", navigationType: "REPLACE" });
  });

  test("選ぶ操作を通らずにルートが入っても、置き換えで作業画面へ移る", () => {
    state.config = { root_dir: null };
    const view = mount(<BootRoute />);
    expect(screen.queryByText("arrived")).toBeNull();

    state.config = { root_dir: "/ws" };
    view.rerender(tree(<BootRoute />));

    expect(at).toEqual({ pathname: "/app", navigationType: "REPLACE" });
  });
});
