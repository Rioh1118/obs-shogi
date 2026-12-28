import { useCallback } from "react";

import { copyText } from "@/shared/api/clipboard/copyText";
import {
  officialSiteUrl,
  openOfficialSite,
  type OfficialSitePage,
} from "@/shared/api/shell/officialSite";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import { siteOpenFailureNotice } from "@/features/settings/lib/siteOpenFailureNotice";

/** 公式サイトのページをブラウザで開く関数を返す。開けない場合は、URL をコピーできる通知を表示する。 */
export function useOpenOfficialSite(): (page: OfficialSitePage) => void {
  const { notify } = useNotify();

  const open = useCallback(
    async (page: OfficialSitePage) => {
      const opened = await openOfficialSite(page);
      if (opened.success) return;

      // TODO(#448): WebView のコンソールの出力は、配布するビルドでは記録されない
      console.error("[officialSite] 公式サイトを開けなかった", page, opened.error);
      notify(siteOpenFailureNotice(officialSiteUrl(page), copyText));
    },
    [notify],
  );

  return useCallback((page: OfficialSitePage) => void open(page), [open]);
}
