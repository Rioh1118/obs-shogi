// @vitest-environment happy-dom
import { useEffect, type ReactNode } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { NotificationProvider } from "@/shared/lib/notification/provider";
import { afterEach, expect, test, vi } from "vitest";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router";

vi.mock("@/app/routing/guards/RequireRootDir", () => {
  const mocked = { RequireRootDir: ({ children }: { children: ReactNode }) => children };
  return mocked satisfies typeof import("@/app/routing/guards/RequireRootDir");
});

const providerRenders = vi.hoisted(() => ({ count: 0 }));
vi.mock("@/app/providers/RuntimeProviders", () => {
  const mocked = {
    RuntimeProviders: ({ children }: { children: ReactNode }) => {
      providerRenders.count += 1;
      return <>{children}</>;
    },
  };
  return mocked satisfies typeof import("@/app/providers/RuntimeProviders");
});

const { default: RuntimeShell } = await import("@/app/routing/RuntimeShell");

afterEach(() => {
  cleanup();
  providerRenders.count = 0;
});

test("URL が変わっても、provider の入れ子は描き直さない", () => {
  let navigate: ReturnType<typeof useNavigate> = () => {};
  function Navigator() {
    navigate = useNavigate();
    return null;
  }

  render(
    <MemoryRouter initialEntries={["/app"]}>
      <Navigator />
      <Routes>
        <Route element={<RuntimeShell />}>
          <Route path="/app" element={<div>pane</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
    { wrapper: NotificationProvider },
  );
  expect(screen.getByText("pane")).toBeTruthy();
  expect(
    providerRenders.count,
    "マウントの直後にタイトルバーの差し込み口を受け取るだけで、provider の入れ子が描き直されている",
  ).toBe(1);

  for (const tab of ["kifu", "analysis", "game", "book", "notes"]) {
    act(() => navigate(`/app?dock=${tab}`));
  }

  expect(
    providerRenders.count,
    "ドックのタブやモーダルを切り替えるたびに、`/app` の provider が全段描き直されている",
  ).toBe(1);
});

test("URL が変わっても、作業画面の中身を作り直さない", () => {
  let navigate: ReturnType<typeof useNavigate> = () => {};
  function Navigator() {
    navigate = useNavigate();
    return null;
  }
  let mounts = 0;
  function Pane() {
    useEffect(() => {
      mounts += 1;
    }, []);
    return <div>pane</div>;
  }

  render(
    <MemoryRouter initialEntries={["/app"]}>
      <Navigator />
      <Routes>
        <Route element={<RuntimeShell />}>
          <Route path="/app" element={<Pane />} />
        </Route>
      </Routes>
    </MemoryRouter>,
    { wrapper: NotificationProvider },
  );
  act(() => navigate("/app?modal=settings"));

  expect(
    mounts,
    "遷移のたびに作業画面が作り直されている。`AppLayout` がローカルに持つ state（サイドバーの開閉）が既定へ戻る。境界を戻すのは `resetKeys` で行い、React の `key` を使わない",
  ).toBe(1);
});
