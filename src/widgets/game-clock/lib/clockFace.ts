import { formatClock, type ClockDisplay } from "@/entities/game-session";

/** 時計の文字盤。大きく出す1つの数字と、その下に小さく添える秒読み */
export type ClockFace = {
  /** 大きく出す数字。次に減る値 */
  main: string;
  /** 大きい数字が秒読みのとき「秒読み」。持ち時間の残りなら `null` */
  mainLabel: "秒読み" | null;
  /** 持ち時間が残っている間に添える秒読みの設定値。秒読みが無い対局と、秒読みに入った後は `null` */
  byoyomi: string | null;
  /** 大きい数字が1時間以上（`H:MM:SS`）か。狭い駒台の列では、これだけ小さく出す */
  hours: boolean;
};

/**
 * どの数字を大きく出すかを決める。
 *
 * 持ち時間を使い切った側は、止まっていても次に減るのは秒読みなので、秒読みを大きく出す。
 * 持ち時間の `0:00` を隣に残すと、減っている数字がどちらか分からない
 * （`design-system/design_system/components/clock.md`）。
 */
export function clockFace(shown: ClockDisplay | null, hasByoyomi: boolean): ClockFace {
  if (shown === null) return { main: "—", mainLabel: null, byoyomi: null, hours: false };
  if (hasByoyomi && shown.mainMs === 0) {
    return withHours({ main: formatClock(shown.byoyomiMs), mainLabel: "秒読み", byoyomi: null });
  }
  return withHours({
    main: formatClock(shown.mainMs),
    mainLabel: null,
    byoyomi: hasByoyomi ? formatClock(shown.byoyomiMs) : null,
  });
}

function withHours(face: Omit<ClockFace, "hours">): ClockFace {
  return { ...face, hours: face.main.split(":").length === 3 };
}
