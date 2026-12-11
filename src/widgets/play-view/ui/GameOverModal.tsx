import { useState } from "react";
import { sideLabel, useGameSession, type GameId, type Side } from "@/entities/game-session";
import { useGameRecord } from "@/features/game-record";
import Button from "@/shared/ui/Button/Button";
import Modal from "@/shared/ui/Modal";
import { gameResultLabel, gameResultReason, playerOutcome } from "../lib/result";
import "./GameOverModal.scss";

/**
 * 終局の結果のモーダル。結末だけを出す（ADR-0011 決定4）。
 *
 * 結果を表にする: 勝敗、理由、手数、対局者ごとの名前と勝ち負け。アプリが何をしたか（棋譜に書いたこと）は
 * 書かない。利用者が知りたいのは対局の結果で、書いた先は対局のタブの記録先の行が示す。
 *
 * 出来事で開き、URL には出さない。終局は一度きりの出来事で、再読み込みしても同じ状態に戻らない。
 *
 * 出さないもの:
 * - 始められなかった対局（`failed`）。押した直後の開始のダイアログに重なる。断りは対局のタブが出す
 * - 棋譜を作れずに中断した対局（V5）。中断の見出しでは、作れなかった理由が伝わらない（判断 P22）
 * - エンジンを終了できなかったこと。終局の後の非同期で決まる値で、モーダルが開いた時点では決まっていない
 */
function GameOverModal() {
  const { view } = useGameSession();
  const { record } = useGameRecord();

  /** 見終わった対局。真偽で持つと、次の対局が終わったときに下ろしたままの旗が残る */
  const [dismissed, setDismissed] = useState<GameId | null>(null);

  if (view.kind !== "over" || view.gameId === dismissed) return null;
  if (record?.notCreated === true) return null;

  const over = view;
  const dismiss = () => setDismissed(over.gameId);
  // 中断も同じ見出し。中断は勝敗の行（勝敗なし）と理由の欄が言う（ShogiHome の「対局終了（中断）」と同じ分け方）
  const heading = "対局が終了しました";
  // 棋譜の並び（先手が先）。盤の並びではない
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
                  {/* 名前が空の対局者は空のまま。名前を作らない */}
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

        {/* 記録先を作る前に終わった対局（最初の探索でエンジンが落ちたなど）には棋譜が無い。探されないよう、それだけは言う */}
        {record?.absPath == null && (
          <p className="game-over__sub">棋譜を作成する前に終わったので、棋譜は作成していません。</p>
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
