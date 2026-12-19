// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { FileTreeNode } from "@/entities/file-tree";
import type { HeaderRead, HeaderRequest } from "@/entities/kifu-headers";

const tree: FileTreeNode = {
  id: "/ws",
  name: "ws",
  path: "/ws",
  isDirectory: true,
  children: [
    {
      id: "/ws/a.kif",
      name: "a.kif",
      path: "/ws/a.kif",
      isDirectory: false,
      lastModified: new Date(1000),
      size: 10,
    },
  ],
};

vi.mock(
  "@/entities/file-tree",
  async (actual) =>
    ({
      ...(await actual<typeof import("@/entities/file-tree")>()),
      useFileTree: (() => ({
        fileTree: tree,
      })) as unknown as typeof import("@/entities/file-tree").useFileTree,
    }) satisfies typeof import("@/entities/file-tree"),
);

let resolveHeaders: (reads: HeaderRead[]) => void = () => {};
const readKifuHeaders = vi.fn(
  (_rootDir: string, _requests: readonly HeaderRequest[]) =>
    new Promise<HeaderRead[]>((resolve) => {
      resolveHeaders = resolve;
    }),
);

vi.mock(
  "@/entities/kifu-headers",
  async (actual) =>
    ({
      ...(await actual<typeof import("@/entities/kifu-headers")>()),
      readKifuHeaders,
    }) satisfies typeof import("@/entities/kifu-headers"),
);

const { useKifuCatalog } = await import("@/features/file-search/model/useKifuCatalog");

const read = (stamp: string, sente: string): HeaderRead => ({
  status: "read",
  path: "/ws/a.kif",
  stamp,
  fields: [["先手", sente]],
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/** 開いて読み終え、閉じてもう一度開き、2回目の読み込みが `second` を返した後の一覧の1本目 */
async function reopenWith(second: HeaderRead) {
  const { result, rerender } = renderHook(({ open }) => useKifuCatalog(open), {
    initialProps: { open: true },
  });
  await act(async () => resolveHeaders([read("s1", "藤井聡太")]));
  const before = result.current.entries[0];
  rerender({ open: false });
  rerender({ open: true });
  await act(async () => resolveHeaders([second]));
  return { before, after: result.current.entries[0] };
}

describe("useKifuCatalog", () => {
  test("読み直したヘッダの欄が前と同じなら、照合用の1本を組み直さない", async () => {
    const { before, after } = await reopenWith(read("s2", "藤井聡太"));
    expect(before.info?.sente).toBe("藤井聡太");
    expect(after).toBe(before);
  });

  test("変わっていないと返った棋譜も、組み直さない", async () => {
    const { before, after } = await reopenWith({ status: "unchanged", path: "/ws/a.kif" });
    expect(after).toBe(before);
  });

  test("欄が変わっていれば組み直す", async () => {
    const { after } = await reopenWith(read("s2", "羽生善治"));
    expect(after.info?.sente).toBe("羽生善治");
  });
});
