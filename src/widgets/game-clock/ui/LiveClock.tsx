import {
  clockDisplay,
  playerNameOf,
  sideGlyph,
  sideLabel,
  tickIntervalMs,
  useNow,
  type GameSessionView,
  type Side,
} from "@/entities/game-session";
import { clockFace, clockTone, spokenClock } from "@/widgets/game-clock/lib/clockFace";

type Props = {
  game: Extract<GameSessionView, { kind: "live" }>;
  side: Side;
  placement: "top" | "bottom";
  inline: boolean;
  /** 盤が対局の記録先ではない棋譜を表示している場合に true である。 */
  elsewhere: boolean;
};

export default function LiveClock({ game, side, placement, inline, elsewhere }: Props) {
  const { clocks } = game;
  const now = useNow(tickIntervalMs(clocks));

  const name = playerNameOf(game, side);
  const isTurn = clocks !== null && game.toMove === side;
  const hasByoyomi = clocks !== null && clocks[side].byoyomiMs > 0;
  const shown = clocks && clockDisplay(clocks, side, now);
  const face = clockFace(shown, hasByoyomi);
  const tone = clockTone(shown);

  return (
    <div
      className={[
        "stand-clock",
        `stand-clock--${placement}`,
        inline && "stand-clock--inline",
        isTurn && "stand-clock--turn",
        elsewhere && "stand-clock--elsewhere",
      ]
        .filter(Boolean)
        .join(" ")}
      role="group"
      aria-label={spokenClock(`${sideLabel(side)} ${name}`, shown, hasByoyomi, isTurn)}
    >
      <div className="stand-clock__face" aria-hidden="true">
        {elsewhere && (
          <>
            <span className="stand-clock__caption">対局の時計</span>
            <span className="stand-clock__who" title={name || sideLabel(side)}>
              {name === "" ? sideLabel(side) : `${sideGlyph(side)}${name}`}
            </span>
          </>
        )}
        {face.mainLabel && <span className="stand-clock__label">{face.mainLabel}</span>}
        <span
          className={[
            "stand-clock__main",
            tone && `stand-clock__main--${tone}`,
            face.hours && "stand-clock__main--hours",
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
