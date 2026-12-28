// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, expect, test, vi } from "vitest";

const TREE = { id: "root", name: "ws", path: "/ws", isDirectory: true, children: [] };

vi.mock("@/entities/file-tree/api/service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/file-tree/api/service")>();
  const mocked = {
    ...actual,
    fetchTree: (async () => ({ success: true, data: TREE })) as unknown as typeof actual.fetchTree,
  };
  return mocked satisfies typeof import("@/entities/file-tree/api/service");
});

const setRootDir = vi.fn();
vi.mock("@/entities/app-config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/app-config")>();
  const mocked = {
    ...actual,
    useAppConfig: (() => ({ setRootDir })) as unknown as typeof actual.useAppConfig,
  };
  return mocked satisfies typeof import("@/entities/app-config");
});

const { FileTreeProvider } = await import("@/entities/file-tree/model/provider");
const { useFileTree } = await import("@/entities/file-tree/model/useFileTree");

afterEach(cleanup);

test("親が描き直しても、ワークスペースもツリーも同じなら値は同じまま", async () => {
  let rerenderParent: () => void = () => {};
  function Parent({ children }: { children: ReactNode }) {
    const [, setTick] = useState(0);
    rerenderParent = () => setTick((n) => n + 1);
    return <FileTreeProvider rootDir="/ws">{children}</FileTreeProvider>;
  }

  const { result } = renderHook(() => useFileTree(), { wrapper: Parent });
  await waitFor(() => expect(result.current.fileTree).not.toBeNull());
  const before = result.current;

  act(() => rerenderParent());

  expect(result.current, "親の描き直しだけでツリーの値が作り直されている").toBe(before);
});
