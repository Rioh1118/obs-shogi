import { isInGame, type GameSessionView, type StartRefusal } from "@/entities/game-session";

/** モーダルの上部に表示する通知。 */
export type StartNotice = {
  kind: "playing" | "closing" | "closeFailed" | "eventsUnavailable" | "analysisRunning";
  tier: "danger" | "warning";
  title: string;
  text: string;
  /** 「対局を始める」を押せない状態にする場合に true である。 */
  blocks: boolean;
};

const NOTICES: Record<StartNotice["kind"], Omit<StartNotice, "kind">> = {
  playing: {
    tier: "danger",
    title: "対局中です",
    text: "いまの対局を中断か投了で終わらせてから始めてください。",
    blocks: true,
  },
  closing: {
    tier: "danger",
    title: "前の対局のエンジンを終了しています",
    text: "終了すると始められます。",
    blocks: true,
  },
  closeFailed: {
    tier: "warning",
    title: "前の対局のエンジンを終了できていません",
    text: "始めると、もう一度終了してから始めます。",
    blocks: false,
  },
  eventsUnavailable: {
    tier: "danger",
    title: "対局の知らせを受け取る準備ができていないので、始められません",
    text: "アプリを再起動してください。",
    blocks: true,
  },
  analysisRunning: {
    tier: "warning",
    title: "検討のエンジンが動いています",
    text: "対局のエンジンと CPU を分け合うので、どちらも読める量が減ります。",
    blocks: false,
  },
};

function notice(kind: StartNotice["kind"]): StartNotice {
  return { kind, ...NOTICES[kind] };
}

/**
 * 該当する通知のうち、優先順位が最も高い1つを返す。該当する通知がない場合は `null` を返す。
 *
 * `closeFailed` の場合は、対局を開始する前に、`closeSession` をもう一度実行する必要がある。
 */
export function startNotice(
  view: GameSessionView,
  analysis: { running: boolean; hasEnginePlayer: boolean },
): StartNotice | null {
  if (isInGame(view)) return notice("playing");
  if (view.kind === "over" && !view.engineClosed) {
    return notice(view.closeFailure === null ? "closing" : "closeFailed");
  }
  if (view.kind === "idle" && view.eventsUnavailable !== null) return notice("eventsUnavailable");
  if (analysis.running && analysis.hasEnginePlayer) return notice("analysisRunning");
  return null;
}

/** 「対局を始める」を押した後に、開始を拒否された理由の文。 */
export const REFUSAL_TEXT: Record<StartRefusal | "recording", string> = {
  recording:
    "前の対局の記録先を作成しているか、削除しています。少し待ってから、もう一度始めてください。",
  held: "対局中です。いまの対局を中断か投了で終わらせてから始めてください。",
  "events-unavailable":
    "対局の知らせを受け取る準備ができていないので、始められません。アプリを再起動してください。",
};
