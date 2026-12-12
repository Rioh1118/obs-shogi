// @vitest-environment happy-dom
import type { ReactNode } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router";

vi.mock("../guards/RequireRootDir", () => {
  const mocked = { RequireRootDir: ({ children }: { children: ReactNode }) => children };
  return mocked satisfies typeof import("../guards/RequireRootDir");
});

const providerRenders = vi.hoisted(() => ({ count: 0 }));
vi.mock("../../providers/RuntimeProviders", () => {
  const mocked = {
    RuntimeProviders: ({ children }: { children: ReactNode }) => {
      providerRenders.count += 1;
      return <>{children}</>;
    },
  };
  return mocked satisfies typeof import("../../providers/RuntimeProviders");
});

const { default: RuntimeShell } = await import("../RuntimeShell");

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
