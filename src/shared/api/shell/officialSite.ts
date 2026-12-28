import { openUrl } from "@tauri-apps/plugin-opener";

import type { AsyncResult } from "@/shared/lib/result";

/** 公式サイトのオリジン。Tauri の `opener:allow-open-url` の権限は、このオリジンの URL だけを許可する。 */
export const OFFICIAL_SITE_ORIGIN = "https://obs-shogi.com";

export const OFFICIAL_SITE_PAGES = {
  guide: "/guide/",
  engineRegister: "/guide/engine/register/",
} as const;

export type OfficialSitePage = keyof typeof OFFICIAL_SITE_PAGES;

export function officialSiteUrl(page: OfficialSitePage): string {
  return `${OFFICIAL_SITE_ORIGIN}${OFFICIAL_SITE_PAGES[page]}`;
}

/** 公式サイトのページを、既定のブラウザで開く。失敗した場合は、例外を発生させないで `success: false` を返す。 */
export async function openOfficialSite(page: OfficialSitePage): AsyncResult<void> {
  try {
    await openUrl(officialSiteUrl(page));
    return { success: true, data: undefined };
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}
