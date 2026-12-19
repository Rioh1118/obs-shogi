import { useCallback } from "react";

import { copyText } from "@/shared/api/clipboard/copyText";
import {
  officialSiteUrl,
  openOfficialSite,
  type OfficialSitePage,
} from "@/shared/api/shell/officialSite";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import { siteOpenFailureNotice } from "@/features/settings/lib/siteOpenFailureNotice";

/**
 * 公式サイトのページを既定のブラウザで開く関数を返す。開けなければ通知に出す。
 *
 * 黙ると押しても何も起きないボタンになる。例外の本文は画面に出さない（プラグインの英語の文言は次の一手を決めない）。
 */
export function useOpenOfficialSite(): (page: OfficialSitePage) => void {
  const { notify } = useNotify();

  const open = useCallback(
    async (page: OfficialSitePage) => {
      const opened = await openOfficialSite(page);
      if (opened.success) return;

      // TODO(#448): webview の console は配布ビルドに残らず、届くのは開発中だけ
      console.error("[officialSite] 公式サイトを開けなかった", page, opened.error);
      notify(siteOpenFailureNotice(officialSiteUrl(page), copyText));
    },
    [notify],
  );

  // 押した側は待たない。失敗は上で通知に出し切っている
  return useCallback((page: OfficialSitePage) => void open(page), [open]);
}
