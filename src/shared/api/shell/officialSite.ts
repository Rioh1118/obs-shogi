import { openUrl } from "@tauri-apps/plugin-opener";

import type { AsyncResult } from "@/shared/lib/result";

/**
 * 公式サイトの起点。capability の `opener:allow-open-url` の scope（`src-tauri/capabilities/`）と同じ綴りにする。
 * ずれると型もビルドも通り、押しても開かないボタンになる。scope の値は `src/__tests__/openerCapability.test.ts` が固定している。
 */
export const OFFICIAL_SITE_ORIGIN = "https://obs-shogi.com";

/**
 * アプリから開いてよい公式サイトのページ。パスは末尾の `/` まで書く（サイトはそこへ転送するので、省くと1回余計に飛ぶ）。
 *
 * 呼び出し側に URL を渡させず鍵で選ばせるのは、開く先を capability の scope より狭くこの表に閉じるため。
 */
export const OFFICIAL_SITE_PAGES = {
  /** ガイドの一覧 */
  guide: "/guide/",
  /** 将棋エンジンと評価関数を登録する */
  engineRegister: "/guide/engine/register/",
} as const;

export type OfficialSitePage = keyof typeof OFFICIAL_SITE_PAGES;

export function officialSiteUrl(page: OfficialSitePage): string {
  return `${OFFICIAL_SITE_ORIGIN}${OFFICIAL_SITE_PAGES[page]}`;
}

/**
 * 公式サイトのページを既定のブラウザで開く。
 *
 * 失敗は投げずに返す。理由（`revealInFileManager` と同じ）は、何が効かなかったかを言えるのが呼び出し側だけだから。
 */
export async function openOfficialSite(page: OfficialSitePage): AsyncResult<void> {
  try {
    await openUrl(officialSiteUrl(page));
    return { success: true, data: undefined };
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}
