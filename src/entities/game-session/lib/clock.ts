import type { ClocksView, Side } from "@/entities/game-session/api/rust-types";

/** 片側の表示値。どちらも「いま出す残り」で、止まっている側は最後に届いた値 */
export type ClockDisplay = {
  mainMs: number;
  byoyomiMs: number;
  /** この側の時計が動いているか。止まっている時計を、動いている時計と同じ見た目にしない */
  running: boolean;
  /** 動いていて、使える残り（持ち時間と秒読みの和）が {@link URGENT_MS} 以下か */
  urgent: boolean;
};

/** 動いている時計を危険の色で出し始める残り（`design-system` の時計の「状態」） */
const URGENT_MS = 10_000;

/**
 * 表示する残り時間。
 *
 * 減らすループを持たない。動いている側は「尽きる時刻 − いま」を切り詰めるだけで、
 * 「持ち時間を使い切ってから秒読みが減り始める」という規則は Rust の中にある
 * （`RunningClock` の doc）。こちらで減らすと、その規則が境界の両側に生える。
 *
 * 時間切れの判定に使わない。0 に見えても終局させるのは Rust。
 * ここの時刻は壁時計なので、飛べばずれる（次の更新で入れ直る）。
 */
export function clockDisplay(clocks: ClocksView, side: Side, now: number): ClockDisplay {
  const clock = clocks[side];
  const running = clocks.running;

  if (running === null || running.side !== side) {
    return { mainMs: clock.mainMs, byoyomiMs: clock.byoyomiMs, running: false, urgent: false };
  }

  const mainMs = Math.max(0, running.mainZeroAt - now);
  // 秒読みは1手ごとに与え直されるので、設定値より大きく出さない
  const byoyomiMs = Math.min(clock.byoyomiMs, Math.max(0, running.byoyomiZeroAt - now));
  return { mainMs, byoyomiMs, running: true, urgent: mainMs + byoyomiMs <= URGENT_MS };
}

/**
 * `M:SS` か `H:MM:SS`。切り上げる。
 *
 * 切り捨てると、残り 999ms から 0ms までの約1秒間ずっと `0:00` を出す。
 * 0 に見えてから終局まで間が空くと、時間切れの判定がこちら側に無いこと
 * （{@link clockDisplay}）が不具合のように見える。切り上げれば `0:00` は本当に 0 のときだけ出る。
 */
export function formatClock(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  const seconds = total % 60;
  const minutes = Math.floor(total / 60) % 60;
  const hours = Math.floor(total / 3600);

  const mm = hours > 0 ? String(minutes).padStart(2, "0") : String(minutes);
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** 読み上げる文（`4分12秒`、`1時間0分5秒`）。切り上げは {@link formatClock} と同じ */
export function speakClock(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  const seconds = total % 60;
  const minutes = Math.floor(total / 60) % 60;
  const hours = Math.floor(total / 3600);
  if (hours > 0) return `${hours}時間${minutes}分${seconds}秒`;
  return minutes > 0 ? `${minutes}分${seconds}秒` : `${seconds}秒`;
}

/**
 * 次に描き直すまでの間隔。動いていないなら描き直さない（`null`）。
 *
 * 秒の表示しか持たないので、1秒より細かく起こしても出る文字は変わらない。
 */
export function tickIntervalMs(clocks: ClocksView | null): number | null {
  return clocks?.running == null ? null : 1000;
}
