import { useState } from "react";
import { sideLabel, useGameSession, type GameId, type Side } from "@/entities/game-session";
import { useGameRecord } from "@/features/game-record";
import Button from "@/shared/ui/Button/Button";
import Modal from "@/shared/ui/Modal";
import { gameResultLabel, gameResultReason, playerOutcome } from "@/widgets/play-view/lib/result";
import "@/widgets/play-view/ui/GameOverModal.scss";

function GameOverModal() {
  const { view } = useGameSession();
  const { record } = useGameRecord();

  const [dismissed, setDismissed] = useState<GameId | null>(null);

  if (view.kind !== "over" || view.gameId === dismissed) return null;

  const over = view;
  const dismiss = () => setDismissed(over.gameId);
  const heading = "対局が終了しました";
  const sides: Side[] = ["black", "white"];

  return (
    <Modal onClose={dismiss} label={heading} variant="dialog" size="sm" scroll="none">
      <div className="game-over">
        <p className="game-over__heading">{heading}</p>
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
          {sides.map((side) => {
            const name = side === "black" ? over.blackName : over.whiteName;
            const outcome = playerOutcome(over, side);
            return (
              <div key={side} className="game-over__row game-over__row--player">
                <dt>{sideLabel(side)}</dt>
                <dd>
                  {name !== "" && (
                    <span className="game-over__name" title={name}>
                      {name}
                    </span>
                  )}
                  {outcome !== null && (
                    <span
                      className={`game-over__outcome${outcome === "勝ち" ? " game-over__outcome--win" : ""}`}
                    >
                      {outcome}
                    </span>
                  )}
                </dd>
              </div>
            );
          })}
        </dl>

        {over.rulingFailure !== null && (
          <p className="game-over__band" role="alert">
            アプリが裁定を返せませんでした（{over.rulingFailure}）
          </p>
        )}
        {record !== null && record.failure !== null && (
          <p className="game-over__band" role="alert">
            記録先の棋譜に書けていない手があります（{record.failure}）
          </p>
        )}

        <div className="game-over__actions">
          <Button tone="primary" onClick={dismiss}>
            閉じる
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export default GameOverModal;
