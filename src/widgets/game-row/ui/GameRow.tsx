import {
  clockDisplay,
  formatClock,
  sideGlyph,
  sideLabel,
  speakClock,
  tickIntervalMs,
  useGameSession,
  useNow,
  type ClocksView,
  type Side,
} from "@/entities/game-session";
import { useRecordOnBoard } from "@/features/game-record";
import "./GameRow.scss";

/**
 * 対局の行。対局中（V1）だけ、タイトルバーの下に1行出る（ADR-0011 決定2）。
 *
 * 時計は対局が走っている間、常に見えているべき値なので、どのタブを見ていても出す。
 * 盤が別の棋譜を開いている間は、行がそのことを出し、押すと記録先を開く（AC-P24）。
 * 時計の見た目の規則は `design-system/design_system/components/clock.md`。
 */
function GameRow() {
  const { view } = useGameSession();
  const { elsewhere, openRecord } = useRecordOnBoard();
  const clocks = view.kind === "live" ? view.clocks : null;
  // 動いている時計が無い間（裁定待ち、最初の値の前）は描き直さない
  const now = useNow(tickIntervalMs(clocks));

  if (view.kind !== "live") return null;

  // 時計が届くまでの `toMove` は仮の値なので、手番を示さない（`GameSessionView` の doc）
  const turn = clocks === null ? null : view.toMove;

  return (
    <div className="game-row" role="group" aria-label="対局">
      {/* 盤の並びに合わせて後手が先 */}
      <SideClock
        side="white"
        name={view.whiteName}
        clocks={clocks}
        now={now}
        turn={turn === "white"}
      />
      <SideClock
        side="black"
        name={view.blackName}
        clocks={clocks}
        now={now}
        turn={turn === "black"}
      />
      {elsewhere && (
        <button type="button" className="game-row__elsewhere" onClick={openRecord}>
          盤は別の棋譜です。記録先を開く
        </button>
      )}
    </div>
  );
}

function SideClock({
  side,
  name,
  clocks,
  now,
  turn,
}: {
  side: Side;
  name: string;
  clocks: ClocksView | null;
  now: number;
  turn: boolean;
}) {
  const shown = clocks === null ? null : clockDisplay(clocks, side, now);
  // 秒読みが無い対局では欄を出さない。止まっている側の値は設定値なので、0 なら秒読みが無い
  const hasByoyomi = clocks !== null && clocks[side].byoyomiMs > 0;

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
      className={`game-row__side${turn ? " game-row__side--turn" : ""}`}
      role="group"
      aria-label={spoken}
    >
      <span className="game-row__glyph" aria-hidden="true">
        {sideGlyph(side)}
      </span>
      <span className="game-row__name" title={name} aria-hidden="true">
        {name}
      </span>
      <span className={`game-row__clock game-row__clock--${state}`} aria-hidden="true">
        {shown === null ? "—" : formatClock(shown.mainMs)}
      </span>
      {hasByoyomi && shown !== null && (
        <span className="game-row__byoyomi" aria-hidden="true">
          <span className="game-row__byoyomiLabel">秒読み</span>
          <span className={`game-row__clock game-row__clock--${state}`}>
            {formatClock(shown.byoyomiMs)}
          </span>
        </span>
      )}
    </div>
  );
}

export default GameRow;
