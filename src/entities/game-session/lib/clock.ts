import type { ClocksView, Side } from "@/entities/game-session/api/rust-types";

/**
 * 1つの側の時計の表示の値。残り時間の単位はミリ秒である。`running` は、時計が動作していることを
 * 示す。`urgent` は、動作している時計の残り時間の合計が10秒以下であることを示す
 */
export type ClockDisplay = {
  mainMs: number;
  byoyomiMs: number;
  running: boolean;
  urgent: boolean;
};

const URGENT_MS = 10_000;

/**
 * `now`（UNIX 時間のミリ秒）の時点の残り時間を返す。表示だけに使用する。残り時間が0でも、
 * 時間切れとは限らない
 */
export function clockDisplay(clocks: ClocksView, side: Side, now: number): ClockDisplay {
  const clock = clocks[side];
  const running = clocks.running;

  if (running === null || running.side !== side) {
    return { mainMs: clock.mainMs, byoyomiMs: clock.byoyomiMs, running: false, urgent: false };
  }

  const mainMs = Math.max(0, running.mainZeroAt - now);
  const byoyomiMs = Math.min(clock.byoyomiMs, Math.max(0, running.byoyomiZeroAt - now));
  return { mainMs, byoyomiMs, running: true, urgent: mainMs + byoyomiMs <= URGENT_MS };
}

/** 残り時間を `M:SS` または `H:MM:SS` の形式にする。秒の端数は切り上げる */
export function formatClock(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  const seconds = total % 60;
  const minutes = Math.floor(total / 60) % 60;
  const hours = Math.floor(total / 3600);

  const mm = hours > 0 ? String(minutes).padStart(2, "0") : String(minutes);
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** 残り時間を、読み上げに使用する文（例: `4分12秒`）にする。秒の端数は切り上げる */
export function speakClock(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  const seconds = total % 60;
  const minutes = Math.floor(total / 60) % 60;
  const hours = Math.floor(total / 3600);
  if (hours > 0) return `${hours}時間${minutes}分${seconds}秒`;
  return minutes > 0 ? `${minutes}分${seconds}秒` : `${seconds}秒`;
}

/** 時計の表示を更新する間隔（ミリ秒）を返す。動作している時計がない場合は `null` を返す */
export function tickIntervalMs(clocks: ClocksView | null): number | null {
  return clocks?.running == null ? null : 1000;
}
