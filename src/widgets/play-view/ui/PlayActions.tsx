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

function PlayActions() {
  const { view, resign, abort } = useGameSession();
  const { notify } = useNotify();
  const [pending, setPending] = useState(false);

  if (view.kind !== "starting" && view.kind !== "live") return null;

  const run = (refusedTitle: string, action: () => AsyncResult<void>) => {
    setPending(true);
    void action().then((result) => {
      setPending(false);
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

function resignTitle(view: GameSessionView, side: Side | null): string {
  if (side !== null) return "投了する";
  if (view.kind !== "live") return "始まりきってから投了できます";
  if (view.humanSides.length === 0) return "エンジン同士の対局では投了できません";
  return "人の手番で投了できます";
}

export default PlayActions;
