import type { NotifyRequest } from "@/shared/lib/notification/types";

/** ページをブラウザで開けなかった場合の通知を返す。利用者は、通知のボタンで URL をコピーできる。 */
export function siteOpenFailureNotice(
  url: string,
  copy: (text: string) => Promise<void>,
): NotifyRequest {
  return {
    tier: "info",
    presentation: "toast",
    title: "ブラウザでページを開けませんでした",
    body: url,
    actions: [
      {
        label: "URL をコピー",
        run: () => copy(url),
        failureBody: "上の URL をブラウザへ入力してください",
      },
    ],
    dedupeKey: `open-site:${url}`,
  };
}
