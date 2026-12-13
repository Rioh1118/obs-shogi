import type { Platform } from "@/shared/lib/platform";

/**
 * ワークスペースの監視が変化を拾えていないことを伝える通知の題と本文。
 *
 * 本文の1文目は、外の変更がいつ出るか。2文目は、直すために利用者ができること。
 * 監視の数の上限に当たるのは Linux（inotify）だけなので、上限の話は Linux にだけ書く。
 * ほかの OS では原因が決まらないので、指示でなく、再起動すると何が起きるかだけを言う
 */
export function watchLostNotice(platform: Platform): { title: string; body: string } {
  const when = "ウィンドウに戻ったときと、このアプリで操作したときに反映します。";
  const fix =
    platform === "linux"
      ? "inotify の上限（fs.inotify.max_user_watches）を上げてから、アプリを再起動してください。"
      : "アプリを再起動すると、監視をもう一度始めます。";
  return { title: "アプリの外での変更を自動で反映できません", body: when + fix };
}
