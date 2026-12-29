import { useGameSession, type Side } from "@/entities/game-session";
import { useBoardOrientation } from "@/features/board-orientation";
import { useGameRecord, useRecordOnBoard } from "@/features/game-record";
import LiveClock from "@/widgets/game-clock/ui/LiveClock";
import "@/widgets/game-clock/ui/StandClock.scss";

/**
 * 駒台の横に表示する、1つの側の時計。
 *
 * 対局の開始を待っている間は、盤が記録先の棋譜を表示している場合だけ、エンジンの側に「起動中…」を表示する。
 */
export default function StandClock({ side }: { side: Side }) {
  const { view } = useGameSession();
  const { record } = useGameRecord();
  const { onBoard, elsewhere } = useRecordOnBoard();
  const { isGotePov } = useBoardOrientation();
  const placement = (side === "white") !== isGotePov ? "top" : "bottom";

  if (view.kind === "live") {
    return <LiveClock game={view} side={side} placement={placement} elsewhere={elsewhere} />;
  }

  const isEngineSide = record !== null && !record.humanSides.includes(side);
  if (view.kind !== "starting" || !onBoard || !isEngineSide) return null;
  return (
    <div className={`stand-clock stand-clock--${placement}`} role="status">
      <span className="stand-clock__starting">起動中…</span>
    </div>
  );
}
