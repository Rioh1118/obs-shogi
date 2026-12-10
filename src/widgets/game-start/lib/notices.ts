import type { GameSessionView } from "@/entities/game-session";

/** ダイアログの上に出す帯。1つだけ出し、重なったら上の行を出す（仕様の「帯」） */
export type StartNotice = {
  kind: "playing" | "closing" | "closeFailed" | "eventsUnavailable" | "analysisRunning";
  tier: "danger" | "warning";
  title: string;
  text: string;
  /** 押せなくするか。danger の3つだけが止める */
  blocks: boolean;
};

const NOTICES: Record<StartNotice["kind"], Omit<StartNotice, "kind">> = {
  playing: {
    tier: "danger",
    title: "対局中です。",
    text: "いまの対局を中断か投了で終わらせてから始めてください。",
    blocks: true,
  },
  closing: {
    tier: "danger",
    title: "前の対局のエンジンを終了しています。",
    text: "終了すると始められます。",
    blocks: true,
  },
  closeFailed: {
    tier: "warning",
    title: "前の対局のエンジンを終了できていません。",
    text: "始めると、もう一度終了してから始めます。",
    blocks: false,
  },
  eventsUnavailable: {
    tier: "danger",
    title: "対局の知らせを受け取る準備ができていないので、始められません。",
    text: "アプリを開き直してください。",
    blocks: true,
  },
  analysisRunning: {
    tier: "warning",
    title: "検討のエンジンが動いています。",
    text: "対局のエンジンと CPU を分け合うので、どちらも読める量が減ります。",
    blocks: false,
  },
};

function notice(kind: StartNotice["kind"]): StartNotice {
  return { kind, ...NOTICES[kind] };
}

/**
 * いま出す帯。無ければ `null`。
 *
 * 終局した対局は、エンジンを止め終えるまで断る。止められなかった（`closeFailure`）なら警告だけにし、
 * 押した時に止め直してから始める（呼ぶ側が `closeSession` を先に通す）。
 * 始められなかった対局（`failed`）は帯を出さない。Rust に残っていないので、そのまま始め直せる。
 */
export function startNotice(
  view: GameSessionView,
  analysis: { running: boolean; hasEnginePlayer: boolean },
): StartNotice | null {
  if (view.kind === "starting" || view.kind === "live") return notice("playing");
  if (view.kind === "over" && !view.engineClosed) {
    return notice(view.closeFailure === null ? "closing" : "closeFailed");
  }
  if (view.kind === "idle" && view.eventsUnavailable !== null) return notice("eventsUnavailable");
  if (analysis.running && analysis.hasEnginePlayer) return notice("analysisRunning");
  return null;
}
