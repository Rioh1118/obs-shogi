import { formatClock, type ClockDisplay } from "@/entities/game-session";

/** 対局の時計に表示する文字列。 */
export type ClockFace = {
  /** 大きく表示する数字。次に減る値である。 */
  main: string;
  /** `main` が秒読みの場合だけ「秒読み」である。 */
  mainLabel: "秒読み" | null;
  /** 持ち時間が残っている間に表示する秒読みの設定の値。表示しない場合は `null` である。 */
  byoyomi: string | null;
  /** `main` が1時間以上の場合に true である。 */
  hours: boolean;
};

/** 時計に表示する文字列を返す。`shown` が `null` の場合は、`main` を「—」にする。 */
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
