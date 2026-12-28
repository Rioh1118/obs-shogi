import { beforeEach, describe, expect, it, vi } from "vitest";

import { revealInFileManager } from "@/shared/api/shell/revealInFileManager";

const revealItemInDir = vi.fn<(path: string) => Promise<void>>();
const openPath = vi.fn<(path: string) => Promise<void>>();

vi.mock("@tauri-apps/plugin-opener", () => ({
  revealItemInDir: (path: string) => revealItemInDir(path),
  openPath: (path: string) => openPath(path),
}));

beforeEach(() => {
  revealItemInDir.mockReset().mockResolvedValue(undefined);
  openPath.mockReset().mockResolvedValue(undefined);
});

describe("revealInFileManager", () => {
  it("`reveal_item_in_dir` を呼ぶ", async () => {
    const revealed = await revealInFileManager("/Users/me/ai");

    expect(revealItemInDir).toHaveBeenCalledWith("/Users/me/ai");
    expect(openPath).not.toHaveBeenCalled();
    expect(revealed.success).toBe(true);
  });

  it("失敗の理由を呼び出し元へ返す", async () => {
    revealItemInDir.mockRejectedValue("No such file or directory (os error 2)");

    const revealed = await revealInFileManager("/Users/me/ai");

    expect(revealed).toEqual({ success: false, error: "No such file or directory (os error 2)" });
  });

  it("例外で落ちても理由が残る", async () => {
    revealItemInDir.mockRejectedValue(new Error("boom"));

    const revealed = await revealInFileManager("/Users/me/ai");

    expect(revealed).toEqual({ success: false, error: "boom" });
  });

  it("空のパスでは何も叩かず、失敗にもしない", async () => {
    const revealed = await revealInFileManager("   ");

    expect(revealItemInDir).not.toHaveBeenCalled();
    expect(revealed.success).toBe(true);
  });
});
