import { useState } from "react";
import { sideGlyph, useGameSession, type GameId } from "@/entities/game-session";
import { useGameRecord } from "@/features/game-record";
import Button from "@/shared/ui/Button/Button";
import Modal from "@/shared/ui/Modal";
import { gameResultLabel, gameResultReason } from "../lib/result";
import "./GameOverModal.scss";

/**
 * 終局を知らせるモーダル。結末だけを出す（ADR-0011 決定4）。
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
  const heading = over.result.reason === "aborted" ? "対局を中断しました" : "対局が終わりました";

  return (
    <Modal onClose={dismiss} label={heading} variant="dialog" size="sm" scroll="none">
      <div className="game-over">
        <p className="game-over__heading">{heading}</p>
        <p className="game-over__result">{gameResultLabel(over.result, over)}</p>
        <p className="game-over__reason">
          {gameResultReason(over.result)} ／ {over.usiMoves.length}手
        </p>
        {/*
          勝敗の行は引き分けと中断で名前を出さないので、別の棋譜を見ていた人が
          誰の対局が終わったのかを読めるよう、対局者の1行を置く。盤の並びに合わせて後手が先
        */}
        <p className="game-over__players">
          {sideGlyph("white")}
          {over.whiteName} ─ {sideGlyph("black")}
          {over.blackName}
        </p>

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

        {/* 記録先を作る前に終わった対局（最初の探索でエンジンが落ちたなど）には、書いた棋譜が無い */}
        <p className="game-over__sub">
          {record?.absPath == null
            ? "棋譜を作成する前に終わったので、棋譜は作成していません。"
            : "結果は棋譜の最後の手に書きました。対局のタブに詳しい結果が残ります。"}
        </p>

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
