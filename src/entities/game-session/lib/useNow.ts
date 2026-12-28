import { useLayoutEffect, useState } from "react";

/**
 * 現在の時刻（UNIX 時間のミリ秒）を返して、`intervalMs` ごとに更新する。`null` の場合は更新しない。
 * `null` から数値に変わった場合は、すぐに現在の時刻に更新する
 */
export function useNow(intervalMs: number | null): number {
  const [now, setNow] = useState(() => Date.now());

  useLayoutEffect(() => {
    if (intervalMs === null) return;

    setNow(Date.now());

    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);

  return now;
}
