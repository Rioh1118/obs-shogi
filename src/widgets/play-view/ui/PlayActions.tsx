import { useState } from "react";
import { Flag, Square } from "lucide-react";
import {
  ALREADY_OVER,
  useGameSession,
  type GameSessionView,
  type Side,
} from "@/entities/game-session";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import type { AsyncResult } from "@/shared/lib/result";
import { resignableSide } from "@/widgets/play-view/lib/resign";
import "@/widgets/play-view/ui/PlayActions.scss";

/**
 * 対局の記号（投了・中断）。**どのタブでも**、ドックのタブの行の右端（検討と盤の操作の左）に出る。
 * 対局はドックの外で進むので、対局のタブを離れても押せる（`docs/spec/features/game-play.md`）。
 *
 * 出すのは始めている間（V0）と対局中（V1）だけ。終わった対局に押すものは無い。
 * その間は、押せなくなっても消さない。消すと押しどころが状態ごとに動く。
 *
 * 盤の向きはここに無い。どのタブでも出す盤の操作の側に1つだけある。
 */
function PlayActions() {
  const { view, resign, abort } = useGameSession();
  const { notify } = useNotify();
  /** 投げている操作。往復の間は投了と中断を押せなくする。押せると2発目が断られ、1発目の結果の上に通知が重なる */
  const [pending, setPending] = useState(false);

  if (view.kind !== "starting" && view.kind !== "live") return null;

  const run = (refusedTitle: string, action: () => AsyncResult<void>) => {
    setPending(true);
    void action().then((result) => {
      setPending(false);
      // 断りの文は長さが決まっておらず、タブの行の中では切れる。行の外の通知なら、どのタブから押しても全文を読める
      // 終局と競って断られたのは故障でない。結末は終局のモーダルが出すので、重ねて知らせない
      if (!result.success && result.error !== ALREADY_OVER) {
        notify({ presentation: "toast", tier: "warning", title: refusedTitle, body: result.error });
      }
    });
  };

  const resignSide = resignableSide(view);
  const live = view.kind === "live";

  return (
    <div className="play-actions" role="group" aria-label="対局" aria-busy={pending}>
      <button
        type="button"
        className="play-actions__iconBtn"
        onClick={() => resignSide !== null && run("投了できませんでした", () => resign(resignSide))}
        disabled={resignSide === null || pending}
        title={resignTitle(view, resignSide)}
        aria-label="投了する"
      >
        <Flag className="play-actions__icon" />
      </button>
      <button
        type="button"
        className="play-actions__iconBtn"
        onClick={() => run("中断できませんでした", abort)}
        disabled={!live || pending}
        title={live ? "対局を中断する（勝敗は付きません）" : "始まりきってから中断できます"}
        aria-label="対局を中断する"
      >
        <Square className="play-actions__icon" />
      </button>
    </div>
  );
}

/** 押せない理由を `title` に書く。「押せない」だけを出さない */
function resignTitle(view: GameSessionView, side: Side | null): string {
  if (side !== null) return "投了する";
  if (view.kind !== "live") return "始まりきってから投了できます";
  if (view.humanSides.length === 0) return "エンジン同士の対局では投了できません";
  return "人の手番で投了できます";
}

export default PlayActions;
