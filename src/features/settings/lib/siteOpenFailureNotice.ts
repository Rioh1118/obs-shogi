import type { NotifyRequest } from "@/shared/lib/notification/types";

/**
 * 公式サイトを開けなかったことの通知を作る。
 *
 * 消えないトーストにして URL をコピーする動作を付ける。ブラウザを呼べない環境では押し直しても開かず、
 * 利用者に残る道は URL を自分でブラウザへ貼ることだけなので、それを1回の押下で渡す。
 */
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
