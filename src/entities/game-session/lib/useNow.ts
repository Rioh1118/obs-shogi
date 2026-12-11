import { useLayoutEffect, useState } from "react";

/**
 * `intervalMs` ごとに進む「いま」。`null` を渡すと止まる。
 *
 * 時計を描くためだけのもの。止まっている時計のために毎秒描き直さない。
 * 動いている側が居ないあいだ（裁定待ち・終局後・対局なし）は出る文字が変わらない。
 */
export function useNow(intervalMs: number | null): number {
  const [now, setNow] = useState(() => Date.now());

  // 画面に出る前に「いま」を入れ直すので、layout effect にする。普通の effect だと、動き出した時計が
  // 1度だけ古い「いま」で描かれる（止まっている間が長いほど、残りが大きく出る）
  useLayoutEffect(() => {
    if (intervalMs === null) return;

    setNow(Date.now());

    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);

  return now;
}
