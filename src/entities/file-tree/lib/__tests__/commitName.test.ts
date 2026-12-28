import { describe, expect, test, vi } from "vitest";
import { commitName } from "@/entities/file-tree/lib/commitName";

const ok = { success: true, data: undefined } as const;
const fail = (code: string) => ({ success: false, error: { code, message: code } }) as never;

describe("commitName", () => {
  test("手前の検証で落ちた名前は、そのまま入力欄へ返す", async () => {
    const run = vi.fn();

    const res = await commitName("研究/2026", run, vi.fn());

    expect(run).not.toHaveBeenCalled();
    expect(res).toEqual({
      ok: false,
      shown: expect.objectContaining({ code: "invalid_name_separator" }),
    });
  });

  test("前後の空白を落とした名前で実行する", async () => {
    const run = vi.fn().mockResolvedValue(ok);
    const onCommitted = vi.fn();

    expect(await commitName("  研究  ", run, onCommitted)).toEqual({ ok: true });
    expect(run).toHaveBeenCalledWith("研究");
    expect(onCommitted).toHaveBeenCalledTimes(1);
  });

  test("名前の失敗は入力欄へ返す", async () => {
    const res = await commitName(
      "研究",
      () => Promise.resolve(fail("invalid_name_reserved")),
      vi.fn(),
    );

    expect(res).toEqual({
      ok: false,
      shown: expect.objectContaining({ code: "invalid_name_reserved" }),
    });
  });

  test("拡張子の失敗も入力欄へ返す", async () => {
    const res = await commitName("研究", () => Promise.resolve(fail("invalid_extension")), vi.fn());

    expect(res).toEqual({
      ok: false,
      shown: expect.objectContaining({ code: "invalid_extension" }),
    });
  });

  test("通らなかったら閉じない", async () => {
    const onCommitted = vi.fn();

    await commitName("研究", () => Promise.resolve(fail("permission_denied")), onCommitted);

    expect(onCommitted).not.toHaveBeenCalled();
  });

  test("名前を直しても通らない失敗は返さない。通知か対話が引き取る", async () => {
    for (const code of ["permission_denied", "io", "not_found", "already_exists"]) {
      expect(await commitName("研究", () => Promise.resolve(fail(code)), vi.fn()), code).toEqual({
        ok: false,
        shown: undefined,
      });
    }
  });
});
