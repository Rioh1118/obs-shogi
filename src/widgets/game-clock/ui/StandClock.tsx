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

/**
 * 片側の対局の時計。対局中（V1）だけ、その対局者の駒台の脇に出る。
 * 始めている間（V0）は、盤が記録先を開いていれば、エンジンの側の同じ場所に「起動中…」を出す。
 * 列は幅の狭いウィンドウで 84px まで縮むので、1行に収まる短さにする。何が起動中かは、すぐ上（下）の対局者名が示す。
 *
 * 盤が別の棋譜を開いている間も同じ場所に出し、「対局の時計」と対局者名を添える。
 * 駒台の上の名前は盤の棋譜の対局者なので、添えないと、その人の残り時間に読める。
 * 時計の見た目の規則は `design-system/design_system/components/clock.md`。
 */
function StandClock({ side }: Props) {
  const { view } = useGameSession();
  const { record } = useGameRecord();
  const { onBoard, elsewhere } = useRecordOnBoard();
  const { isGotePov } = useBoardOrientation();
  const clocks = view.kind === "live" ? view.clocks : null;
  // 動いている時計が無い間（裁定待ち、最初の値の前）は描き直さない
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
  // 時計が届くまでの `toMove` は仮の値なので、手番を示さない（`GameSessionView` の doc）
  const turn = clocks !== null && view.toMove === side;
  const shown = clocks === null ? null : clockDisplay(clocks, side, now);
  // 秒読みが無い対局では欄を出さない。止まっている側の値は設定値なので、0 なら秒読みが無い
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
              {/* 名前が空の対局者は、空のまま記号と語で示す */}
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

/**
 * 画面のどちらの駒台の脇にいるか。上（左の列）なら名前の下で盤は右、下（右の列）なら名前の上で盤は左。
 * 盤を回すと駒台ごと入れ替わる。中身は回し戻してあるので、揃えと余白はこの向きで決める
 */
function placementOf(side: Side, isGotePov: boolean): "top" | "bottom" {
  return (side === "white") !== isGotePov ? "top" : "bottom";
}

export default StandClock;
