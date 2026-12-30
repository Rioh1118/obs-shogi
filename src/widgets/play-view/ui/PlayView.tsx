import type { ReactNode } from "react";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import Button from "@/shared/ui/Button/Button";
import Spinner from "@/shared/ui/Spinner";
import { usePlayPhase } from "@/widgets/play-view/model/usePlayPhase";
import { GameResult } from "@/widgets/play-view/ui/GameResult";
import { LiveGame } from "@/widgets/play-view/ui/LiveGame";
import { PlayProblem } from "@/widgets/play-view/ui/PlayProblem";
import "@/widgets/play-view/ui/PlayView.scss";

function StartFailure({ children }: { children: ReactNode }) {
  const { openModal } = useURLParams();
  return (
    <div className="play-view">
      <PlayProblem>{children}</PlayProblem>
      <div>
        <Button onClick={() => openModal("game-start")}>やり直す</Button>
      </div>
    </div>
  );
}

export default function PlayView() {
  const phase = usePlayPhase();

  switch (phase.kind) {
    case "idle":
      return (
        <div className="play-view">
          <p>対局していません</p>
          {phase.eventsUnavailable !== null && (
            <PlayProblem>
              対局の知らせを受け取る準備ができていないので、始められません（
              {phase.eventsUnavailable}）。アプリを再起動してください。
            </PlayProblem>
          )}
        </div>
      );

    case "preparing":
      return (
        <div className="play-view">
          <Spinner label="対局を準備中…" />
          <p className="play-view__sub">
            評価関数や定跡の読み込みに数十秒かかることがあります。始まりきると時計が動き出します。
          </p>
        </div>
      );

    case "notCreated":
      return (
        <StartFailure>
          対局を始められませんでした（{phase.reason}）。棋譜は作成していません。
        </StartFailure>
      );

    case "notStarted":
      return (
        <StartFailure>
          対局を始められませんでした（{phase.reason}）。
          {phase.undiscardedPath === null
            ? "棋譜は作成していません。"
            : `作成した棋譜を削除できませんでした（${phase.undiscardedPath}）。`}
        </StartFailure>
      );

    case "live":
      return <LiveGame game={phase} />;

    case "over":
      return <GameResult over={phase} />;
  }
}
