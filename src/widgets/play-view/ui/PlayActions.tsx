import { useState } from "react";
import { Flag, Square } from "lucide-react";
import { ALREADY_OVER, isInGame, useGameSession } from "@/entities/game-session";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import type { AsyncResult } from "@/shared/lib/result";
import { resignableSide, resignTitle } from "@/widgets/play-view/lib/resign";
import "@/widgets/play-view/ui/PlayActions.scss";

export default function PlayActions() {
  const { view, resign, abort } = useGameSession();
  const { notify } = useNotify();
  const [pending, setPending] = useState(false);

  const run = async (refusedTitle: string, action: () => AsyncResult<void>) => {
    setPending(true);
    const result = await action();
    setPending(false);
    if (result.success || result.error === ALREADY_OVER) return;
    notify({ presentation: "toast", tier: "warning", title: refusedTitle, body: result.error });
  };

  if (!isInGame(view)) return null;

  const resignSide = resignableSide(view);
  const live = view.kind === "live";

  return (
    <div className="play-actions" role="group" aria-label="対局" aria-busy={pending}>
      <button
        type="button"
        className="play-actions__button"
        onClick={() =>
          resignSide !== null && void run("投了できませんでした", () => resign(resignSide))
        }
        disabled={resignSide === null || pending}
        title={resignTitle(view)}
      >
        <Flag size={16} aria-hidden="true" />
        <span className="play-actions__label">投了</span>
      </button>
      <button
        type="button"
        className="play-actions__button"
        onClick={() => void run("中断できませんでした", abort)}
        disabled={!live || pending}
        title={live ? "対局を中断する（勝敗は付きません）" : "始まりきってから中断できます"}
      >
        <Square size={16} aria-hidden="true" />
        <span className="play-actions__label">対局を中断</span>
      </button>
    </div>
  );
}
