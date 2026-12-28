import {
  clockDisplay,
  sideGlyph,
  sideLabel,
  speakClock,
  tickIntervalMs,
  useGameSession,
  useNow,
  type Side,
} from "@/entities/game-session";
import { useBoardOrientation } from "@/features/board-orientation";
import { useGameRecord, useRecordOnBoard } from "@/features/game-record";
import { clockFace } from "@/widgets/game-clock/lib/clockFace";
import "@/widgets/game-clock/ui/StandClock.scss";

type Props = {
  side: Side;
};

function StandClock({ side }: Props) {
  const { view } = useGameSession();
  const { record } = useGameRecord();
  const { onBoard, elsewhere } = useRecordOnBoard();
  const { isGotePov } = useBoardOrientation();
  const clocks = view.kind === "live" ? view.clocks : null;
  const now = useNow(tickIntervalMs(clocks));

  if (view.kind === "starting") {
    if (!onBoard || record === null || record.humanSides.includes(side)) return null;
    return (
      <div className={`stand-clock stand-clock--${placementOf(side, isGotePov)}`} role="status">
        <span className="stand-clock__starting">起動中…</span>
      </div>
    );
  }
  if (view.kind !== "live") return null;

  const name = side === "black" ? view.blackName : view.whiteName;
  const placement = placementOf(side, isGotePov);
  const turn = clocks !== null && view.toMove === side;
  const shown = clocks === null ? null : clockDisplay(clocks, side, now);
  const hasByoyomi = clocks !== null && clocks[side].byoyomiMs > 0;
  const face = clockFace(shown, hasByoyomi);

  const state =
    shown === null ? "" : shown.urgent ? "urgent" : shown.running ? "running" : "stopped";
  const spoken =
    shown === null
      ? `${sideLabel(side)} ${name}`
      : `${sideLabel(side)} ${name} 残り ${speakClock(shown.mainMs)}${
          hasByoyomi ? ` 秒読み ${speakClock(shown.byoyomiMs)}` : ""
        }${turn ? " 手番" : ""}`;

  return (
    <div
      className={[
        "stand-clock",
        `stand-clock--${placement}`,
        turn ? "stand-clock--turn" : "",
        elsewhere ? "stand-clock--elsewhere" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      role="group"
      aria-label={spoken}
    >
      <div className="stand-clock__face" aria-hidden="true">
        {elsewhere && (
          <>
            <span className="stand-clock__caption">対局の時計</span>
            <span className="stand-clock__who" title={name}>
              {name === "" ? sideLabel(side) : `${sideGlyph(side)}${name}`}
            </span>
          </>
        )}
        {face.mainLabel && <span className="stand-clock__label">{face.mainLabel}</span>}
        <span
          className={[
            "stand-clock__main",
            state ? `stand-clock__main--${state}` : "",
            face.hours ? "stand-clock__main--hours" : "",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          {face.main}
        </span>
        {face.byoyomi && (
          <span className="stand-clock__byoyomi">
            <span className="stand-clock__label">秒読み</span> {face.byoyomi}
          </span>
        )}
      </div>
    </div>
  );
}

function placementOf(side: Side, isGotePov: boolean): "top" | "bottom" {
  return (side === "white") !== isGotePov ? "top" : "bottom";
}

export default StandClock;
