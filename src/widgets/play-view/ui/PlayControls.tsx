import { useEffect, useState } from "react";
import { Flag, RotateCw, Square } from "lucide-react";
import { useGameSession, type GameSessionView, type Side } from "@/entities/game-session";
import { useCommandKey, withKey } from "@/entities/keybinding";
import { useBoardOrientation } from "@/features/board-orientation";
import type { AsyncResult } from "@/shared/lib/result";
import { resignableSide } from "../lib/resign";
import "./PlayControls.scss";

/**
 * 対局のタブの操作列。ドックのタブと同じ行に出る。並びは 向き・投了・中断。
 *
 * 出すのは始めている間（V0）と対局中（V1）だけ。終わった対局に押すものは無い
 * （`docs/spec/features/game-play.md` の「駒台の脇の時計と、対局のタブ」）。
 * その間は、押せなくなっても消さない。消すと押しどころが状態ごとに動く。
 *
 * 左の欄は、押した操作の往復（投げている間と、断られた理由）だけを出す。
 * 対局の状態は本体と駒台の脇の時計が出す（ADR-0011 決定3）。ここでも出すと、同じ状態の描き手が3つになる。
 *
 * 指す操作はここに無い。着手は盤で行う。
 */
function PlayControls() {
  const { view, resign, abort } = useGameSession();
  const { isGotePov, toggle: togglePov } = useBoardOrientation();
  const povKey = useCommandKey("board.togglePov");

  /** 押した操作が断られた理由。断られた操作は状態を動かさないので、押した場所で返す */
  const [refusal, setRefusal] = useState<string | null>(null);
  /** 投げている操作。往復の間は投了と中断を沈める。沈めないと2発目が断られ、1発目の結果の上に貼り付く */
  const [pending, setPending] = useState<string | null>(null);

  // 状態が動いたなら、前の断りはもう当てはまらない
  useEffect(() => {
    setRefusal(null);
  }, [view.kind]);

  if (view.kind !== "starting" && view.kind !== "live") return null;

  const run = (label: string, action: () => AsyncResult<void>) => {
    setRefusal(null);
    setPending(label);
    void action().then((result) => {
      setPending(null);
      setRefusal(result.success ? null : result.error);
    });
  };

  const resignSide = resignableSide(view);
  const live = view.kind === "live";

  return (
    <div className="play-controls">
      <div className="play-controls__status">
        {pending !== null ? (
          <span className="play-controls__text" role="status">
            {pending}
          </span>
        ) : (
          refusal !== null && (
            <span className="play-controls__text play-controls__text--refusal" role="alert">
              {refusal}
            </span>
          )
        )}
      </div>

      <div className="play-controls__actions" role="group" aria-label="盤と対局">
        {/* 向きは対局の状態で沈めない。見え方を変えるだけで、対局に触らない */}
        <button
          type="button"
          className="play-controls__iconBtn"
          onClick={togglePov}
          title={withKey(isGotePov ? "先手視点に戻す" : "後手視点にする", povKey)}
          aria-pressed={isGotePov}
        >
          <RotateCw className="play-controls__icon" />
        </button>
        <button
          type="button"
          className="play-controls__iconBtn"
          onClick={() => resignSide !== null && run("投了しています…", () => resign(resignSide))}
          disabled={resignSide === null || pending !== null}
          title={resignTitle(view, resignSide)}
        >
          <Flag className="play-controls__icon" />
        </button>
        <button
          type="button"
          className="play-controls__iconBtn"
          onClick={() => run("中断しています…", abort)}
          disabled={!live || pending !== null}
          title={live ? "対局を中断する（勝敗は付きません）" : "始まりきってから中断できます"}
        >
          <Square className="play-controls__icon" />
        </button>
      </div>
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

export default PlayControls;
