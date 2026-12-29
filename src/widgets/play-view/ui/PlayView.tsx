import type { ReactNode } from "react";
import { useGameSession } from "@/entities/game-session";
import { useGameRecord } from "@/features/game-record";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import Button from "@/shared/ui/Button/Button";
import Spinner from "@/shared/ui/Spinner";
import { playPhaseOf } from "@/widgets/play-view/lib/playPhase";
import { gameResultLabel, gameResultReason } from "@/widgets/play-view/lib/result";
import PlayBand from "@/widgets/play-view/ui/PlayBand";
import PlayPlayers from "@/widgets/play-view/ui/PlayPlayers";
import {
  RecordElsewhereBand,
  RecordFailureBand,
  RecordPath,
} from "@/widgets/play-view/ui/PlayRecord";
import "@/widgets/play-view/ui/PlayView.scss";

/** 対局をしていない場合の、中央に配置する表示。 */
function Slate({ children }: { children: ReactNode }) {
  return <div className="play-view play-view--slate">{children}</div>;
}

/** 開始に失敗した理由と、対局を開始するモーダルを開くボタン。 */
function RetrySlate({ children }: { children: ReactNode }) {
  const { openModal } = useURLParams();
  return (
    <Slate>
      <PlayBand tone="danger">{children}</PlayBand>
      <Button tone="primary" size="sm" onClick={() => openModal("game-start")}>
        やり直す
      </Button>
    </Slate>
  );
}

function RulingFailureBand({ reason }: { reason: string | null }) {
  return (
    reason !== null && <PlayBand tone="danger">アプリが裁定を返せませんでした（{reason}）</PlayBand>
  );
}

export default function PlayView() {
  const { view } = useGameSession();
  const { record } = useGameRecord();
  const phase = playPhaseOf(view, record);

  switch (phase.kind) {
    case "idle":
      return (
        <Slate>
          <p className="play-view__lead">対局していません</p>
          {phase.eventsUnavailable !== null && (
            <PlayBand tone="danger">
              対局の知らせを受け取る準備ができていないので、始められません（
              {phase.eventsUnavailable}）。アプリを再起動してください。
            </PlayBand>
          )}
        </Slate>
      );

    case "preparing":
      return (
        <Slate>
          <Spinner label="対局を準備中…" />
          <p className="play-view__sub">
            評価関数や定跡の読み込みに数十秒かかることがあります。始まりきると時計が動き出します。
          </p>
        </Slate>
      );

    case "notCreated":
      return (
        <RetrySlate>
          対局を始められませんでした（{phase.reason}）。棋譜は作成していません。
        </RetrySlate>
      );

    case "notStarted":
      return (
        <RetrySlate>
          対局を始められませんでした（{phase.reason}）。
          {phase.undiscardedPath === null
            ? "棋譜は作成していません。"
            : `作成した棋譜を削除できませんでした（${phase.undiscardedPath}）。`}
        </RetrySlate>
      );

    case "live":
      return (
        <div className="play-view">
          <PlayPlayers game={phase} humanSides={phase.humanSides} />
          <p className="play-view__progress">
            <span>{phase.usiMoves.length}手</span>
            {phase.awaitingRuling && <span className="play-view__ruling">裁定中</span>}
          </p>
          <RecordFailureBand />
          <RulingFailureBand reason={phase.rulingFailure} />
          <RecordElsewhereBand />
          <RecordPath />
        </div>
      );

    case "over":
      return (
        <div className="play-view">
          <p className="play-view__result">{gameResultLabel(phase)}</p>
          <p className="play-view__reason">
            {gameResultReason(phase)} ／ {phase.usiMoves.length}手
          </p>
          <PlayPlayers game={phase} humanSides={null} />
          <RecordFailureBand />
          <RulingFailureBand reason={phase.rulingFailure} />
          {phase.closeFailure !== null && (
            <PlayBand tone="danger">
              エンジンを終了できませんでした（{phase.closeFailure}
              ）。次の対局を始めるときに、もう一度終了します。
            </PlayBand>
          )}
          <RecordElsewhereBand />
          <RecordPath />
        </div>
      );
  }
}
