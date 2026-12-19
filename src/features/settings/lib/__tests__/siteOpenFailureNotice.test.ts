import { describe, expect, it, vi } from "vitest";

import { siteOpenFailureNotice } from "@/features/settings/lib/siteOpenFailureNotice";

describe("siteOpenFailureNotice", () => {
  const url = "https://obs-shogi.com/guide/";

  // 消えると URL を読み取る前に手掛かりが無くなる
  it("消えないトーストで、本文に URL を出す", () => {
    const notice = siteOpenFailureNotice(url, vi.fn());

    expect(notice).toMatchObject({ tier: "info", presentation: "toast", body: url });
    expect("autoDismiss" in notice && notice.autoDismiss).toBeFalsy();
  });

  it("動作は、開けなかった URL をコピーする", async () => {
    const copy = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    const notice = siteOpenFailureNotice(url, copy);
    const actions = "actions" in notice ? notice.actions : undefined;
    if (!actions) throw new Error("動作が無い");

    await actions[0].run();

    expect(copy).toHaveBeenCalledWith(url);
  });
});
