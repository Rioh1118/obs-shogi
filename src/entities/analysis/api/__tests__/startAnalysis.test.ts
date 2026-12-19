import { beforeEach, describe, expect, test, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());

vi.mock(
  "@tauri-apps/api/core",
  async (actual) =>
    ({
      ...(await actual<typeof import("@tauri-apps/api/core")>()),
      invoke,
    }) satisfies typeof import("@tauri-apps/api/core"),
);

const { startAnalysis } = await import("@/entities/analysis/api/tauri");

beforeEach(() => {
  invoke.mockReset();
  invoke.mockResolvedValue("session-1");
});

describe("startAnalysis", () => {
  test("SFEN を手を加えずに Rust の position へ渡し、セッションの識別子を返す", async () => {
    const sfen = "sfen lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

    await expect(startAnalysis(sfen)).resolves.toBe("session-1");

    expect(invoke).toHaveBeenCalledExactlyOnceWith("start_analysis", { position: sfen });
  });
});
