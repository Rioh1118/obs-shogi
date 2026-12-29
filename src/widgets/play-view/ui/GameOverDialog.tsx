import {
  playerNameOf,
  sideLabel,
  SIDES,
  type GameSessionView,
  type Side,
} from "@/entities/game-session";
import { useGameRecord } from "@/features/game-record";
import Button from "@/shared/ui/Button/Button";
import Modal from "@/shared/ui/Modal";
import { gameResultLabel, gameResultReason, playerOutcome } from "@/widgets/play-view/lib/result";
import "@/widgets/play-view/ui/GameOverModal.scss";

const HEADING = "対局が終了しました";

type OverView = Extract<GameSessionView, { kind: "over" }>;

function PlayerRow({ over, side }: { over: OverView; side: Side }) {
  const name = playerNameOf(over, side);
  const outcome = playerOutcome(over, side);
  const winClass = outcome === "勝ち" ? " game-over__outcome--win" : "";

  return (
    <div className="game-over__row game-over__row--player">
      <dt>{sideLabel(side)}</dt>
      <dd>
        {name !== "" && (
          <span className="game-over__name" title={name}>
            {name}
          </span>
        )}
        {outcome !== null && <span className={`game-over__outcome${winClass}`}>{outcome}</span>}
      </dd>
    </div>
  );
}

export default function GameOverDialog({ over, onClose }: { over: OverView; onClose: () => void }) {
  const { record } = useGameRecord();
  const recordFailure = record?.failure ?? null;

  return (
    <Modal onClose={onClose} label={HEADING} variant="dialog" size="sm" scroll="none">
      <div className="game-over">
        <p className="game-over__heading">{HEADING}</p>
        <p className="game-over__result">{gameResultLabel(over)}</p>
        <dl className="game-over__table">
          <div className="game-over__row">
            <dt>理由</dt>
            <dd>{gameResultReason(over)}</dd>
          </div>
          <div className="game-over__row">
            <dt>手数</dt>
            <dd>{over.usiMoves.length}手</dd>
          </div>
          {SIDES.map((side) => (
            <PlayerRow key={side} over={over} side={side} />
          ))}
        </dl>

        {over.rulingFailure !== null && (
          <p className="game-over__band" role="alert">
            アプリが裁定を返せませんでした（{over.rulingFailure}）
          </p>
        )}
        {recordFailure !== null && (
          <p className="game-over__band" role="alert">
            記録先の棋譜に書けていない手があります（{recordFailure}）
          </p>
        )}

        <div className="game-over__actions">
          <Button tone="primary" onClick={onClose}>
            閉じる
          </Button>
        </div>
      </div>
    </Modal>
  );
}
