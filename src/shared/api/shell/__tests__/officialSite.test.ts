import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  OFFICIAL_SITE_ORIGIN,
  OFFICIAL_SITE_PAGES,
  officialSiteUrl,
  openOfficialSite,
} from "@/shared/api/shell/officialSite";

const openUrl = vi.fn<(url: string) => Promise<void>>();

vi.mock("@tauri-apps/plugin-opener", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tauri-apps/plugin-opener")>();
  const mocked = { ...actual, openUrl: (url: string | URL) => openUrl(String(url)) };
  return mocked satisfies typeof import("@tauri-apps/plugin-opener");
});

beforeEach(() => {
  openUrl.mockReset().mockResolvedValue(undefined);
});

describe("openOfficialSite", () => {
  it("ページの鍵から組んだ URL を開く", async () => {
    const opened = await openOfficialSite("engineRegister");

    expect(openUrl).toHaveBeenCalledWith("https://obs-shogi.com/guide/engine/register/");
    expect(opened.success).toBe(true);
  });

  // Tauri の reject は文字列で返る。scope に当たらないときもこの形
  it("失敗の理由を呼び出し元へ返す", async () => {
    openUrl.mockRejectedValue("Not allowed to open url");

    const opened = await openOfficialSite("guide");

    expect(opened).toEqual({ success: false, error: "Not allowed to open url" });
  });
});

describe("公式サイトのページ", () => {
  // サイトは末尾の `/` へ転送する。省くと転送を1回挟む
  it.each(Object.keys(OFFICIAL_SITE_PAGES) as (keyof typeof OFFICIAL_SITE_PAGES)[])(
    "%s は起点の下にあり、末尾が `/`",
    (page) => {
      const url = officialSiteUrl(page);
      expect(url.startsWith(`${OFFICIAL_SITE_ORIGIN}/`)).toBe(true);
      expect(url.endsWith("/")).toBe(true);
    },
  );
});
