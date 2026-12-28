import type { ReactNode } from "react";
import { useFileTree } from "@/entities/file-tree";
import { sideGlyph, useGameSession, type Side } from "@/entities/game-session";
import { useGameRecord, useRecordOnBoard } from "@/features/game-record";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import Button from "@/shared/ui/Button/Button";
import Spinner from "@/shared/ui/Spinner";
import { gameResultLabel, gameResultReason } from "@/widgets/play-view/lib/result";
import { recordPathLabel } from "@/widgets/play-view/lib/recordPath";
import "@/widgets/play-view/ui/PlayView.scss";

function PlayView() {
  const { view } = useGameSession();
  const { record } = useGameRecord();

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
              ）。アプリを再起動してください。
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

function Starting() {
  return (
    <Slate>
      <Spinner label="対局を準備中…" />
      <p className="play-view__sub">
        {"評価関数や定跡の読み込みに数十秒かかることがあります。始まりきると時計が動き出します。"}
      </p>
    </Slate>
  );
}

function Slate({ children }: { children: ReactNode }) {
  return <div className="play-view play-view--slate">{children}</div>;
}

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

function Players({
  blackName,
  whiteName,
  humanSides,
}: {
  blackName: string;
  whiteName: string;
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

function RecordRow() {
  const { record } = useGameRecord();
  const { fileTree } = useFileTree();
  const absPath = record?.absPath ?? null;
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
