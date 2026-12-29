import { describe, expect, test } from "vitest";
import { folderBadge } from "@/features/settings/lib/folderStatus";

describe("folderBadge", () => {
  test("読み込み直している間は、前回の問題が残っていても語を出さない", () => {
    expect(folderBadge(true, { status: "loading", last: null }, 1)).toBeNull();
  });

  test("読み込みが終わって問題があれば「注意あり」を出す", () => {
    const loaded = {
      root: "/ai",
      index: {
        engine_root: "/ai",
        engines_dir: { path: "/ai/engines", exists: true, kind: "dir" as const },
        engines: [],
        profiles: [],
      },
    };

    expect(folderBadge(true, { status: "ready", loaded }, 1)).toEqual({
      tone: "warn",
      text: "注意あり",
    });
    expect(folderBadge(true, { status: "ready", loaded }, 0)).toBeNull();
  });
});
