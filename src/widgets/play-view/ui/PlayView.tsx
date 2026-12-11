import type { ReactNode } from "react";
import { useFileTree } from "@/entities/file-tree";
import { sideGlyph, useGameSession, type Side } from "@/entities/game-session";
import { useGameRecord, useRecordOnBoard } from "@/features/game-record";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import Button from "@/shared/ui/Button/Button";
import { gameResultLabel, gameResultReason } from "../lib/result";
import { recordPathLabel } from "../lib/recordPath";
import "./PlayView.scss";

/**
 * 対局のタブの本体。進行の記録と、故障の説明を出す（ADR-0011 決定3）。
 *
 * 状態は `docs/spec/features/game-play.md` の「状態」の V0〜V4。時計は出さない。時計は駒台の脇
 * （`widgets/game-clock`）が持ち、タブを離れても見える（ADR-0021）。
 */
function PlayView() {
  const { view } = useGameSession();
  const { record } = useGameRecord();

  // 押してから進行が `start` を受けるまでは、書き手だけが対局を知っている（ADR-0022）
  if (record?.createFailure != null) {
    return (
      <Retry>対局を始められませんでした（{record.createFailure}）。棋譜は作成していません。</Retry>
    );
  }
  if (record?.creating === true) return <Starting />;

  switch (view.kind) {
    case "idle":
      return (
        <Slate>
          <p className="play-view__lead">対局していません</p>
          {view.eventsUnavailable !== null && (
            <Band tone="danger">
              対局の知らせを受け取る準備ができていないので、始められません（{view.eventsUnavailable}
              ）。アプリを開き直してください。
            </Band>
          )}
        </Slate>
      );

    case "starting":
      return <Starting />;

    case "failed":
      return (
        <Retry>
          対局を始められませんでした（{view.message}）。
          {record?.undiscardedPath != null
            ? `作成した棋譜を削除できませんでした（${record.undiscardedPath}）。`
            : "棋譜は作成していません。"}
        </Retry>
      );

    case "live":
      return (
        <div className="play-view">
          <Players
            blackName={view.blackName}
            whiteName={view.whiteName}
            humanSides={view.humanSides}
          />
          <p className="play-view__progress">
            <span>{view.usiMoves.length}手</span>
            {view.awaitingRuling && <span className="play-view__ruling">裁定中</span>}
          </p>
          <Bands rulingFailure={view.rulingFailure} closeFailure={null} />
          <RecordRow />
        </div>
      );

    case "over":
      return (
        <div className="play-view">
          <p className="play-view__result">{gameResultLabel(view)}</p>
          <p className="play-view__reason">
            {gameResultReason(view)} ／ {view.usiMoves.length}手
          </p>
          <Players blackName={view.blackName} whiteName={view.whiteName} humanSides={null} />
          <Bands rulingFailure={view.rulingFailure} closeFailure={view.closeFailure} />
          <RecordRow />
        </div>
      );
  }
}

/** 始めている（V0） */
function Starting() {
  return (
    <Slate>
      <p className="play-view__lead" role="status">
        始めています…
      </p>
      <p className="play-view__sub">
        エンジンを起動しています（評価関数や定跡の読み込みに数十秒かかることがあります）。始まりきると時計が動き出します。
      </p>
    </Slate>
  );
}

/** 対局が無い・始めている。1枚だけ中央に置く */
function Slate({ children }: { children: ReactNode }) {
  return <div className="play-view play-view--slate">{children}</div>;
}

/** 始められなかった（V4）。断りと「やり直す」を同じ場所に置く（ADR-0011 決定5） */
function Retry({ children }: { children: ReactNode }) {
  const { openModal } = useURLParams();
  return (
    <Slate>
      <Band tone="danger">{children}</Band>
      <Button tone="primary" size="sm" onClick={() => openModal("game-start")}>
        やり直す
      </Button>
    </Slate>
  );
}

/** 対局者2つ。盤の並びに合わせて上が後手 */
function Players({
  blackName,
  whiteName,
  humanSides,
}: {
  blackName: string;
  whiteName: string;
  /** 対局中なら人が指す側。終局後は `null` で、人かエンジンかを出さない */
  humanSides: readonly Side[] | null;
}) {
  const rows: { side: Side; name: string }[] = [
    { side: "white", name: whiteName },
    { side: "black", name: blackName },
  ];
  return (
    <dl className={`play-view__players${humanSides === null ? " play-view__players--noKind" : ""}`}>
      {rows.map(({ side, name }) => (
        <div key={side} className="play-view__player">
          <dt className="play-view__side">{sideGlyph(side)}</dt>
          <dd className="play-view__name" title={name}>
            {name}
          </dd>
          {humanSides !== null && (
            <dd className="play-view__kind">{humanSides.includes(side) ? "人" : "エンジン"}</dd>
          )}
        </div>
      ))}
    </dl>
  );
}

/**
 * 故障の帯。対局は止めずに続くもの（書けない・裁定を返せない）と、終局後のもの（エンジンを終了できない）。
 *
 * 記録できなかった理由は書き手が持つ。書けなかっただけなら次の手で書き直して消え、
 * 手を棋譜に組めなかったなら、その後の手も書かないので消えない（`GameRecordView.rewrites`）。
 */
function Bands({
  rulingFailure,
  closeFailure,
}: {
  rulingFailure: string | null;
  closeFailure: string | null;
}) {
  const { record } = useGameRecord();
  const { elsewhere, openRecord } = useRecordOnBoard();
  const writeFailure = record?.failure ?? null;

  return (
    <>
      {writeFailure !== null && (
        <Band tone="danger">
          {record?.rewrites === true
            ? `記録先の棋譜に書けませんでした（${writeFailure}）。次の手で、抜けた手から書き直します。`
            : `記録先の棋譜に書けませんでした（${writeFailure}）。この後の手は棋譜に書きません。`}
        </Band>
      )}
      {rulingFailure !== null && (
        <Band tone="danger">アプリが裁定を返せませんでした（{rulingFailure}）</Band>
      )}
      {closeFailure !== null && (
        <Band tone="danger">
          エンジンを終了できませんでした（{closeFailure}
          ）。次の対局を始めるときに、もう一度終了します。
        </Band>
      )}
      {elsewhere && (
        <Band tone="info">
          盤は別の棋譜を開いています。対局の手は記録先に書き続けます。
          <Button size="sm" onClick={openRecord}>
            記録先を開く
          </Button>
        </Band>
      )}
    </>
  );
}

/** 記録先のパス。ツリーの根から書く */
function RecordRow() {
  const { record } = useGameRecord();
  const { fileTree } = useFileTree();
  const absPath = record?.absPath ?? null;
  // 棋譜は `start` の前に作るので、始まった対局には記録先がある（ADR-0022）
  if (absPath === null) return null;

  return (
    <p className="play-view__record">
      <span className="play-view__recordLabel">記録先</span>
      <span className="play-view__recordPath" title={absPath}>
        {recordPathLabel(absPath, fileTree?.path ?? null)}
      </span>
    </p>
  );
}

/**
 * 帯。失敗は `alert`、伝えるだけのものは `status` の役にする（`design-system` の知らせの帯）
 */
function Band({ tone, children }: { tone: "danger" | "info"; children: ReactNode }) {
  return (
    <div
      className={`play-view__band play-view__band--${tone}`}
      role={tone === "danger" ? "alert" : "status"}
    >
      {children}
    </div>
  );
}

export default PlayView;
