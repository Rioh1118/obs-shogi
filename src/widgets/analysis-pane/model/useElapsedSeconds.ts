import { useEffect, useState } from "react";

const secondsSince = (startedAt: number) =>
  Math.max(0, Math.floor((Date.now() - startedAt) / 1000));

/**
 * 経過した秒数を返す。`running` が true の間だけ更新して、false になった後は、最後の値を返す。
 *
 * `startedAt` は開始の時刻（ミリ秒）である。省略した場合は、`running` が true になった時刻から数える。
 */
export function useElapsedSeconds(running: boolean, startedAt?: number): number {
  const [seconds, setSeconds] = useState(() =>
    startedAt === undefined ? 0 : secondsSince(startedAt),
  );

  useEffect(() => {
    if (!running) return;
    const from = startedAt ?? Date.now();
    const update = () => setSeconds(secondsSince(from));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [running, startedAt]);

  return seconds;
}
