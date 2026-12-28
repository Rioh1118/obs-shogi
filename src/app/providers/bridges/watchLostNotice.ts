import type { Platform } from "@/shared/lib/platform";

export function watchLostNotice(platform: Platform): { title: string; body: string } {
  const when = "ウィンドウに戻ったときと、このアプリで操作したときに反映します。";
  const fix =
    platform === "linux"
      ? "inotify の上限（fs.inotify.max_user_watches）を上げてから、アプリを再起動してください。"
      : "アプリを再起動すると、監視をもう一度始めます。";
  return { title: "アプリ外での変更を自動で反映できません", body: when + fix };
}
