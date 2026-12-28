import type { NotifyRequest } from "@/shared/lib/notification/types";

/** フォルダをファイルマネージャーで開けなかった場合の通知を返す。同じパスの通知は1つだけ表示する。 */
export function revealFailureNotice(label: string, path: string): NotifyRequest {
  return {
    tier: "info",
    presentation: "toast",
    autoDismiss: true,
    title: `${label}を開けませんでした`,
    body: "場所が変わったか、ファイル管理ソフトを呼べていません",
    dedupeKey: `reveal:${path}`,
  };
}

type StaleCreateOutcome = "created" | "name-error" | "failed";

const STALE_CREATE_BODY: Record<StaleCreateOutcome, string> = {
  created: "切り替える前のエンジンのフォルダでの結果です",
  "name-error": "名前を直してから作成し直してください",
  failed: "同じ名前で作成し直せます",
};

/** 評価関数と定跡のフォルダを作成している間に、エンジンのフォルダが変更された場合の通知を返す。 */
export function staleCreateNotice(
  root: string,
  name: string,
  outcome: StaleCreateOutcome,
): NotifyRequest {
  const created = outcome === "created";
  return {
    tier: created ? "info" : "warning",
    presentation: "toast",
    autoDismiss: true,
    title: created
      ? `前のフォルダに「${name}」を作成しました`
      : `前のフォルダに「${name}」を作成できませんでした`,
    body: STALE_CREATE_BODY[outcome],
    dedupeKey: `create-profile:${root}/${name}`,
  };
}
