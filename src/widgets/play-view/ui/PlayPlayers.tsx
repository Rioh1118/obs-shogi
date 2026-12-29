import { playerNameOf, sideGlyph, type Side } from "@/entities/game-session";

const TOP_TO_BOTTOM: readonly Side[] = ["white", "black"];

type Props = {
  game: { blackName: string; whiteName: string };
  /** 人が指す側。`null` の場合は、人とエンジンのどちらであるかを表示しない。 */
  humanSides: readonly Side[] | null;
};

export default function PlayPlayers({ game, humanSides }: Props) {
  return (
    <dl className={`play-view__players${humanSides === null ? " play-view__players--noKind" : ""}`}>
      {TOP_TO_BOTTOM.map((side) => {
        const name = playerNameOf(game, side);
        return (
          <div key={side} className="play-view__player">
            <dt className="play-view__side">{sideGlyph(side)}</dt>
            <dd className="play-view__name" title={name}>
              {name}
            </dd>
            {humanSides !== null && (
              <dd className="play-view__kind">{humanSides.includes(side) ? "人" : "エンジン"}</dd>
            )}
          </div>
        );
      })}
    </dl>
  );
}
