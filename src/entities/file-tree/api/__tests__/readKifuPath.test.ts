import { describe, expect, test, vi } from "vitest";

const readFile = vi.fn();
vi.mock("@/entities/file-tree/api/fileSystem", () => ({
  readFile: (...a: unknown[]) => readFile(...a),
}));

const { readKifu } = await import("@/entities/file-tree/api/service");

const NODE = { path: "/root/a.kif", isDirectory: false } as never;

describe("readKifu", () => {
  test("path を持たない失敗にも、読もうとした棋譜のパスを載せる", async () => {
    readFile.mockRejectedValue({ code: "io", message: "permission denied" });

    const result = await readKifu(NODE);

    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.path).toBe("/root/a.kif");
  });

  test("Rust が積んだ path は上書きしない", async () => {
    readFile.mockRejectedValue({ code: "not_found", message: "gone", path: "/root/moved.kif" });

    const result = await readKifu(NODE);

    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.path).toBe("/root/moved.kif");
  });
});
